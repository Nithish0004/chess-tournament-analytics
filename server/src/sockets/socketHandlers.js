import bcrypt from 'bcrypt';
import { SOCKET_EVENTS } from './events.js';
import { pool } from '../config/db.js';

/**
 * Socket rate limiter: sliding window counter per socket ID.
 * Limits flood / DoS attempts over WebSocket connections.
 */
class SocketRateLimiter {
  constructor(maxRequests = 40, windowMs = 5000) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
    this.buckets = new Map();
  }

  isAllowed(socketId) {
    const now = Date.now();
    let bucket = this.buckets.get(socketId);

    if (!bucket) {
      bucket = [];
      this.buckets.set(socketId, bucket);
    }

    // Purge timestamps older than the window
    const cutoff = now - this.windowMs;
    while (bucket.length > 0 && bucket[0] < cutoff) {
      bucket.shift();
    }

    if (bucket.length >= this.maxRequests) {
      return false;
    }

    bucket.push(now);
    return true;
  }

  cleanup(socketId) {
    this.buckets.delete(socketId);
  }
}

const rateLimiter = new SocketRateLimiter(40, 5000);

/**
 * Standard acknowledgment response helpers
 */
export const makeSuccessAck = (data = {}) => ({
  success: true,
  timestamp: Date.now(),
  ...data,
});

export const makeErrorAck = (code, message) => ({
  success: false,
  error: {
    code: String(code || 'INTERNAL_ERROR'),
    message: String(message || 'An unexpected error occurred'),
  },
  timestamp: Date.now(),
});

/**
 * Revalidates user authorization and status directly against MySQL before sensitive operations.
 * If user has been suspended, deleted, or unverified since connection, terminates socket session.
 *
 * @param {import('socket.io').Socket} socket
 * @returns {Promise<{ authorized: boolean, code?: string, user?: object }>}
 */
export async function revalidateUserAuthorization(socket) {
  const userId = socket.data?.user?.userId;
  if (!userId) {
    return { authorized: false, code: 'UNAUTHORIZED' };
  }

  try {
    const [rows] = await pool.query(
      `SELECT user_id, email, role, status, approval_status, player_id
       FROM app_user
       WHERE user_id = ?`,
      [userId]
    );

    if (rows.length === 0) {
      console.warn(`[SOCKET_REVOCATION] User ${userId} no longer exists in app_user. Forcing disconnect.`);
      socket.emit(SOCKET_EVENTS.SERVER.GAME_ERROR, {
        code: 'ACCOUNT_NOT_FOUND',
        message: 'Account record no longer exists. Session terminated.',
      });
      socket.disconnect(true);
      return { authorized: false, code: 'ACCOUNT_NOT_FOUND' };
    }

    const current = rows[0];

    // Status revalidation: Immediately eject suspended or pending accounts
    if (current.status !== 'ACTIVE') {
      console.warn(`[SOCKET_REVOCATION] User ${userId} is now ${current.status}. Forcing disconnect.`);
      socket.emit(SOCKET_EVENTS.SERVER.GAME_ERROR, {
        code: `ACCOUNT_${current.status}`,
        message: `Account is ${current.status.toLowerCase().replace('_', ' ')}. Session terminated.`,
      });
      socket.disconnect(true);
      return { authorized: false, code: `ACCOUNT_${current.status}` };
    }

    // Role revalidation: If role was revoked or changed
    if (current.role !== socket.data.user.role) {
      console.warn(`[SOCKET_REVOCATION] User ${userId} role changed from ${socket.data.user.role} to ${current.role}. Forcing disconnect.`);
      socket.emit(SOCKET_EVENTS.SERVER.GAME_ERROR, {
        code: 'ROLE_REVOKED',
        message: 'Account role permissions have changed. Please log in again.',
      });
      socket.disconnect(true);
      return { authorized: false, code: 'ROLE_REVOKED' };
    }

    // Synchronize latest approval status and player eligibility
    socket.data.user.approvalStatus = current.approval_status;
    socket.data.user.playerId = current.player_id ? Number(current.player_id) : null;
    socket.data.user.isApprovedPlayer = Boolean(
      current.player_id &&
      current.role === 'PLAYER' &&
      current.status === 'ACTIVE' &&
      current.approval_status === 'APPROVED'
    );

    return { authorized: true, user: socket.data.user };
  } catch (err) {
    console.error(`[SOCKET_REVALIDATE_ERROR] Failed to revalidate user ${userId}:`, err.message);
    return { authorized: false, code: 'DATABASE_ERROR' };
  }
}

/**
 * Setup lifecycle and gameplay event listeners on authenticated socket connections
 *
 * @param {import('socket.io').Server} io
 * @param {import('../rooms/RoomManager.js').RoomManager} roomManager
 */
export function setupSocketHandlers(io, roomManager) {
  io.on('connection', (socket) => {
    const user = socket.data.user;

    // Safe sanitized logging (zero secrets or credentials)
    console.log(
      `[SOCKET] Authenticated connection established: socketId=${socket.id}, userId=${user.userId}, role=${user.role}, playerId=${user.playerId ?? 'none'}`
    );

    // Enforce JWT expiration during the active socket session
    let expiryTimer = null;
    if (user.tokenExp) {
      const msUntilExpiry = (user.tokenExp * 1000) - Date.now();
      if (msUntilExpiry > 0) {
        expiryTimer = setTimeout(() => {
          console.log(`[SOCKET_SESSION_EXPIRED] Disconnecting socket ${socket.id} (user ${user.userId}) due to token expiration.`);
          socket.emit(SOCKET_EVENTS.SERVER.GAME_ERROR, {
            code: 'SESSION_EXPIRED',
            message: 'Your authentication session has expired. Please log in again.',
          });
          socket.disconnect(true);
        }, msUntilExpiry);
      } else {
        socket.disconnect(true);
        return;
      }
    }

    // Initial connection confirmation event
    socket.emit(SOCKET_EVENTS.SERVER.AUTH_SUCCESS, {
      userId: user.userId,
      role: user.role,
      playerId: user.playerId,
      isApprovedPlayer: user.isApprovedPlayer,
      connectedAt: Date.now(),
    });

    /**
     * Minimal Authenticated Connectivity Test Event
     */
    socket.on(SOCKET_EVENTS.CLIENT.SYSTEM_PING, (payload, callback) => {
      if (!rateLimiter.isAllowed(socket.id)) {
        const errorResponse = makeErrorAck('RATE_LIMIT_EXCEEDED', 'Too many socket requests. Please slow down.');
        socket.emit(SOCKET_EVENTS.SERVER.GAME_ERROR, errorResponse.error);
        if (typeof callback === 'function') callback(errorResponse);
        return;
      }

      const clientTimestamp = payload?.timestamp || null;
      const response = makeSuccessAck({
        message: 'pong',
        clientTimestamp,
        serverTimestamp: Date.now(),
        verifiedUser: {
          userId: user.userId,
          role: user.role,
          playerId: user.playerId,
          isApprovedPlayer: user.isApprovedPlayer,
        },
      });

      socket.emit(SOCKET_EVENTS.SERVER.SYSTEM_PONG, response);
      if (typeof callback === 'function') callback(response);
    });

    /**
     * Explicit Logout / Session Termination
     */
    socket.on('auth:logout', () => {
      console.log(`[SOCKET] User ${user.userId} requested logout. Closing socket ${socket.id}.`);
      socket.disconnect(true);
    });

    /**
     * 1. Room Join: room:join
     * Payload: { roomId: string, password?: string }
     */
    socket.on(SOCKET_EVENTS.CLIENT.ROOM_JOIN, async (payload, callback) => {
      if (!rateLimiter.isAllowed(socket.id)) {
        const err = makeErrorAck('RATE_LIMIT_EXCEEDED', 'Too many requests.');
        if (typeof callback === 'function') callback(err);
        return;
      }

      const authCheck = await revalidateUserAuthorization(socket);
      if (!authCheck.authorized) {
        const err = makeErrorAck(authCheck.code || 'UNAUTHORIZED', 'Authorization revalidation failed.');
        if (typeof callback === 'function') callback(err);
        return;
      }

      const { roomId, password } = payload || {};
      if (!roomId || typeof roomId !== 'string' || roomId.trim() === '') {
        const err = makeErrorAck('INVALID_PAYLOAD', 'roomId is required.');
        if (typeof callback === 'function') callback(err);
        return;
      }

      const room = await roomManager.getOrLoadRoom(roomId.trim());
      if (!room) {
        const err = makeErrorAck('ROOM_NOT_FOUND', 'The requested room does not exist.');
        if (typeof callback === 'function') callback(err);
        return;
      }

      // Password verification for casual rooms
      if (room.roomType === 'CASUAL' && room.passwordHash) {
        const isAlreadySeated =
          (room.whitePlayer && room.whitePlayer.userId === user.userId) ||
          (room.blackPlayer && room.blackPlayer.userId === user.userId);

        if (!isAlreadySeated) {
          if (!password) {
            const err = makeErrorAck('PASSWORD_REQUIRED', 'Password is required to enter this private casual room.');
            if (typeof callback === 'function') callback(err);
            return;
          }
          const isMatch = await bcrypt.compare(password, room.passwordHash);
          if (!isMatch) {
            const err = makeErrorAck('INVALID_ROOM_PASSWORD', 'Invalid password for this private room.');
            if (typeof callback === 'function') callback(err);
            return;
          }
        }
      }

      // Execute seat join / reconnection
      const joinRes = await room.handleJoin(socket, socket.data.user, password);
      if (!joinRes.success) {
        const err = makeErrorAck('JOIN_REJECTED', joinRes.error);
        if (typeof callback === 'function') callback(err);
        return;
      }

      socket.data.joinedRoomId = room.roomId;

      const ack = makeSuccessAck({
        roomId: room.roomId,
        color: joinRes.color || null,
        isOverseer: joinRes.isOverseer || false,
        roomState: joinRes.roomState,
      });

      if (typeof callback === 'function') callback(ack);
    });

    /**
     * 2. Room Leave: room:leave
     */
    socket.on(SOCKET_EVENTS.CLIENT.ROOM_LEAVE, async (payload, callback) => {
      const roomId = payload?.roomId || socket.data.joinedRoomId;
      if (roomId) {
        const room = roomManager.getRoom(roomId);
        if (room) {
          room.handleDisconnect(socket.id);
        }
        socket.leave(roomId);
        delete socket.data.joinedRoomId;
      }
      if (typeof callback === 'function') callback(makeSuccessAck({ left: true }));
    });

    /**
     * 3. Player Readiness Confirmation: player:set_ready
     */
    socket.on(SOCKET_EVENTS.CLIENT.PLAYER_SET_READY, async (payload, callback) => {
      if (!rateLimiter.isAllowed(socket.id)) {
        const err = makeErrorAck('RATE_LIMIT_EXCEEDED', 'Too many requests.');
        if (typeof callback === 'function') callback(err);
        return;
      }

      const authCheck = await revalidateUserAuthorization(socket);
      if (!authCheck.authorized) {
        const err = makeErrorAck(authCheck.code || 'UNAUTHORIZED', 'Authorization revalidation failed.');
        if (typeof callback === 'function') callback(err);
        return;
      }

      const roomId = payload?.roomId || socket.data.joinedRoomId;
      if (!roomId) {
        const err = makeErrorAck('ROOM_ID_REQUIRED', 'roomId is required.');
        if (typeof callback === 'function') callback(err);
        return;
      }

      const room = roomManager.getRoom(roomId);
      if (!room) {
        const err = makeErrorAck('ROOM_NOT_FOUND', 'Room not found.');
        if (typeof callback === 'function') callback(err);
        return;
      }

      const readyRes = await room.handleReady(user.userId);
      if (!readyRes.success) {
        const err = makeErrorAck('READY_FAILED', readyRes.error);
        if (typeof callback === 'function') callback(err);
        return;
      }

      if (typeof callback === 'function') callback(makeSuccessAck(readyRes));
    });

    /**
     * 4. Move Submission: game:move
     * Hardened event contract enforcing:
     * - roomId, matchId, expectedPly, requestId, move: { from, to, promotion }
     */
    socket.on(SOCKET_EVENTS.CLIENT.GAME_MOVE, async (payload, callback) => {
      if (!rateLimiter.isAllowed(socket.id)) {
        const err = makeErrorAck('RATE_LIMIT_EXCEEDED', 'Too many requests.');
        if (typeof callback === 'function') callback(err);
        return;
      }

      const authCheck = await revalidateUserAuthorization(socket);
      if (!authCheck.authorized) {
        const err = makeErrorAck(authCheck.code || 'UNAUTHORIZED', 'Authorization revalidation failed.');
        if (typeof callback === 'function') callback(err);
        return;
      }

      // Check player approval
      if (user.role === 'PLAYER' && !socket.data.user.isApprovedPlayer) {
        const err = makeErrorAck('APPROVAL_REQUIRED', 'Player account is pending administrator approval.');
        socket.emit(SOCKET_EVENTS.SERVER.GAME_ERROR, err.error);
        if (typeof callback === 'function') callback(err);
        return;
      }

      const { roomId, matchId, expectedPly, requestId, move } = payload || {};
      const targetRoomId = roomId || socket.data.joinedRoomId;

      if (!targetRoomId || !move || !move.from || !move.to) {
        const err = makeErrorAck('INVALID_MOVE_PAYLOAD', 'roomId and move coordinates (from, to) are required.');
        if (typeof callback === 'function') callback(err);
        return;
      }

      const room = roomManager.getRoom(targetRoomId);
      if (!room) {
        const err = makeErrorAck('ROOM_NOT_FOUND', 'Active room not found in memory.');
        if (typeof callback === 'function') callback(err);
        return;
      }

      const moveRes = await room.handleMove({
        userId: user.userId,
        playerId: user.playerId,
        roomId: targetRoomId,
        matchId: matchId || room.matchId,
        expectedPly,
        requestId,
        move,
      });

      if (!moveRes.success) {
        const err = makeErrorAck(moveRes.error || 'ILLEGAL_MOVE', moveRes.error);
        socket.emit(SOCKET_EVENTS.SERVER.GAME_ERROR, err.error);
        if (typeof callback === 'function') callback(err);
        return;
      }

      if (typeof callback === 'function') callback(makeSuccessAck(moveRes));
    });

    /**
     * 5. Offer Draw: game:offer_draw
     */
    socket.on(SOCKET_EVENTS.CLIENT.GAME_OFFER_DRAW, async (payload, callback) => {
      const roomId = payload?.roomId || socket.data.joinedRoomId;
      const room = roomManager.getRoom(roomId);
      if (!room) {
        const err = makeErrorAck('ROOM_NOT_FOUND', 'Room not found.');
        if (typeof callback === 'function') callback(err);
        return;
      }

      const drawRes = room.handleOfferDraw(user.userId);
      if (!drawRes.success) {
        const err = makeErrorAck(drawRes.error || 'DRAW_OFFER_FAILED', drawRes.error);
        if (typeof callback === 'function') callback(err);
        return;
      }

      if (typeof callback === 'function') callback(makeSuccessAck(drawRes));
    });

    /**
     * 6. Respond to Draw: game:respond_draw
     */
    socket.on(SOCKET_EVENTS.CLIENT.GAME_RESPOND_DRAW, async (payload, callback) => {
      const { roomId, accept } = payload || {};
      const targetRoomId = roomId || socket.data.joinedRoomId;
      const room = roomManager.getRoom(targetRoomId);
      if (!room) {
        const err = makeErrorAck('ROOM_NOT_FOUND', 'Room not found.');
        if (typeof callback === 'function') callback(err);
        return;
      }

      const respRes = await room.handleRespondDraw(user.userId, Boolean(accept));
      if (!respRes.success) {
        const err = makeErrorAck(respRes.error || 'DRAW_RESPONSE_FAILED', respRes.error);
        if (typeof callback === 'function') callback(err);
        return;
      }

      if (typeof callback === 'function') callback(makeSuccessAck(respRes));
    });

    /**
     * 7. Resign Match: game:resign
     */
    socket.on(SOCKET_EVENTS.CLIENT.GAME_RESIGN, async (payload, callback) => {
      const roomId = payload?.roomId || socket.data.joinedRoomId;
      const room = roomManager.getRoom(roomId);
      if (!room) {
        const err = makeErrorAck('ROOM_NOT_FOUND', 'Room not found.');
        if (typeof callback === 'function') callback(err);
        return;
      }

      const res = await room.handleResign(user.userId);
      if (!res.success) {
        const err = makeErrorAck(res.error || 'RESIGN_FAILED', res.error);
        if (typeof callback === 'function') callback(err);
        return;
      }

      if (typeof callback === 'function') callback(makeSuccessAck(res));
    });

    /**
     * 8. Synchronize State: game:sync_request
     */
    socket.on(SOCKET_EVENTS.CLIENT.GAME_SYNC_REQUEST, async (payload, callback) => {
      const roomId = payload?.roomId || socket.data.joinedRoomId;
      const room = roomManager.getRoom(roomId);
      if (!room) {
        const err = makeErrorAck('ROOM_NOT_FOUND', 'Room not found.');
        if (typeof callback === 'function') callback(err);
        return;
      }

      const state = room.getRoomState();
      socket.emit(SOCKET_EVENTS.SERVER.ROOM_UPDATED, { roomState: state });
      if (typeof callback === 'function') callback(makeSuccessAck({ roomState: state }));
    });

    /**
     * Disconnect handler
     */
    socket.on('disconnect', (reason) => {
      if (expiryTimer) {
        clearTimeout(expiryTimer);
        expiryTimer = null;
      }
      rateLimiter.cleanup(socket.id);

      if (socket.data.joinedRoomId) {
        const room = roomManager.getRoom(socket.data.joinedRoomId);
        if (room) {
          room.handleDisconnect(socket.id);
        }
      }

      console.log(
        `[SOCKET] Disconnected: socketId=${socket.id}, userId=${user.userId}, reason=${reason}`
      );
    });
  });
}

export default setupSocketHandlers;

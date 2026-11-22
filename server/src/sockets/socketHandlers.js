import { SOCKET_EVENTS } from './events.js';

/**
 * Socket rate limiter: sliding window counter per socket ID.
 * Limits flood / DoS attempts over WebSocket connections.
 */
class SocketRateLimiter {
  constructor(maxRequests = 30, windowMs = 5000) {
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
 * Helper to produce standard acknowledgment responses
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
 * Setup lifecycle event listeners on authenticated socket connections
 */
export function setupSocketHandlers(io) {
  io.on('connection', (socket) => {
    const user = socket.data.user;

    // Safe sanitized logging (zero secrets or credentials)
    console.log(
      `[SOCKET] Authenticated connection established: socketId=${socket.id}, userId=${user.userId}, role=${user.role}, playerId=${user.playerId ?? 'none'}`
    );

    // Initial connection confirmation event
    socket.emit(SOCKET_EVENTS.SERVER.AUTH_SUCCESS, {
      userId: user.userId,
      role: user.role,
      playerId: user.playerId,
      isPlayer: user.isPlayer,
      connectedAt: Date.now(),
    });

    /**
     * Minimal Authenticated Connectivity Test Event
     * Allows frontend and test suites to verify active, authorized bi-directional communication.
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
          isPlayer: user.isPlayer,
        },
      });

      socket.emit(SOCKET_EVENTS.SERVER.SYSTEM_PONG, response);
      if (typeof callback === 'function') callback(response);
    });

    /**
     * Stubs for defined Phase 3 gameplay event contracts.
     * Prevents unhandled event leakage and returns clean architectural status.
     */
    const gameplayEvents = [
      SOCKET_EVENTS.CLIENT.ROOM_JOIN,
      SOCKET_EVENTS.CLIENT.ROOM_LEAVE,
      SOCKET_EVENTS.CLIENT.PLAYER_SET_READY,
      SOCKET_EVENTS.CLIENT.GAME_MOVE,
      SOCKET_EVENTS.CLIENT.GAME_OFFER_DRAW,
      SOCKET_EVENTS.CLIENT.GAME_RESPOND_DRAW,
      SOCKET_EVENTS.CLIENT.GAME_RESIGN,
      SOCKET_EVENTS.CLIENT.GAME_SYNC_REQUEST,
    ];

    gameplayEvents.forEach((eventName) => {
      socket.on(eventName, (_payload, callback) => {
        if (!rateLimiter.isAllowed(socket.id)) {
          const errRes = makeErrorAck('RATE_LIMIT_EXCEEDED', 'Too many requests');
          if (typeof callback === 'function') callback(errRes);
          return;
        }

        const notImplementedRes = makeErrorAck(
          'FEATURE_SCHEDULED_PHASE_3',
          `The '${eventName}' event contract is registered for Phase 3 engine integration.`
        );

        socket.emit(SOCKET_EVENTS.SERVER.GAME_ERROR, notImplementedRes.error);
        if (typeof callback === 'function') {
          callback(notImplementedRes);
        }
      });
    });

    /**
     * Disconnect handler
     */
    socket.on('disconnect', (reason) => {
      rateLimiter.cleanup(socket.id);
      console.log(
        `[SOCKET] Disconnected: socketId=${socket.id}, userId=${user.userId}, reason=${reason}`
      );
    });
  });
}

export default setupSocketHandlers;

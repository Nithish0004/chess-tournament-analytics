import { verifyToken } from '../utils/jwt.js';
import { pool } from '../config/db.js';

/**
 * Socket.IO Handshake Authentication Middleware
 *
 * Enforces strict, verified authentication for all incoming real-time socket connections:
 * 1. Extracts JWT from socket.handshake.auth.token or Authorization header.
 * 2. Cryptographically verifies JWT signature and expiration.
 * 3. Resolves user identity strictly against the authoritative `app_user` table.
 *    (Rejects ambiguous IDs to prevent collisions with legacy user_account / admin_user tables).
 * 4. Verifies account status = 'ACTIVE' and validates role and player claims.
 * 5. Attaches an immutable verified identity record to `socket.data.user`.
 * 6. Never exposes password hashes, secrets or sensitive tokens.
 */
export const socketAuthMiddleware = async (socket, next) => {
  try {
    // 1. Extract token from auth payload or fallback authorization header
    let rawToken = socket.handshake.auth?.token;
    if (!rawToken && socket.handshake.headers?.authorization) {
      const header = socket.handshake.headers.authorization;
      if (typeof header === 'string' && header.startsWith('Bearer ')) {
        rawToken = header.slice(7).trim();
      }
    }

    if (!rawToken || typeof rawToken !== 'string' || rawToken.trim() === '') {
      const err = new Error('AUTHENTICATION_REQUIRED: Missing authentication token');
      err.data = { code: 'AUTHENTICATION_REQUIRED' };
      return next(err);
    }

    // 2. Verify JWT signature & expiration
    let decoded;
    try {
      decoded = verifyToken(rawToken.trim());
    } catch (jwtErr) {
      if (jwtErr.name === 'TokenExpiredError') {
        const err = new Error('TOKEN_EXPIRED: Authentication session has expired');
        err.data = { code: 'TOKEN_EXPIRED' };
        return next(err);
      }
      const err = new Error('INVALID_TOKEN: Token verification failed');
      err.data = { code: 'INVALID_TOKEN' };
      return next(err);
    }

    if (!decoded || !decoded.user_id) {
      const err = new Error('INVALID_TOKEN_PAYLOAD: Missing user identifier claim');
      err.data = { code: 'INVALID_TOKEN_PAYLOAD' };
      return next(err);
    }

    const userId = Number(decoded.user_id);
    if (!Number.isInteger(userId) || userId <= 0) {
      const err = new Error('INVALID_TOKEN_PAYLOAD: Malformed user identifier');
      err.data = { code: 'INVALID_TOKEN_PAYLOAD' };
      return next(err);
    }

    // 3. Database identity resolution against authoritative `app_user` table
    const [rows] = await pool.query(
      `SELECT u.user_id, u.email, u.full_name, u.role, u.status, u.approval_status, u.player_id,
              p.name AS player_name, p.current_rating AS player_rating
       FROM app_user u
       LEFT JOIN player p ON p.player_id = u.player_id
       WHERE u.user_id = ?`,
      [userId]
    );

    if (rows.length === 0) {
      // Identity not present in primary app_user table.
      // Do not blindly resolve against legacy user_account or admin_user to prevent identity spoofing.
      const err = new Error('IDENTITY_UNRESOLVED: User not found in primary account system');
      err.data = { code: 'IDENTITY_UNRESOLVED' };
      return next(err);
    }

    const user = rows[0];

    // 4. Verify account status
    if (user.status !== 'ACTIVE') {
      const err = new Error(`ACCOUNT_${user.status}: Account is ${user.status.toLowerCase().replace('_', ' ')}`);
      err.data = { code: `ACCOUNT_${user.status}` };
      return next(err);
    }

    // 5. Cross-check token claims against database reality
    if (decoded.role && decoded.role !== user.role) {
      const err = new Error('CLAIM_MISMATCH: Role claim does not match current account status');
      err.data = { code: 'CLAIM_MISMATCH' };
      return next(err);
    }

    if (
      decoded.player_id != null &&
      user.player_id != null &&
      Number(decoded.player_id) !== Number(user.player_id)
    ) {
      const err = new Error('CLAIM_MISMATCH: Player claim does not match current account record');
      err.data = { code: 'CLAIM_MISMATCH' };
      return next(err);
    }

    // 6. Attach verified immutable identity to socket session (safe from client tampering)
    socket.data.user = {
      userId: user.user_id,
      email: user.email,
      fullName: user.full_name,
      role: user.role,
      status: user.status,
      approvalStatus: user.approval_status,
      playerId: user.player_id ? Number(user.player_id) : null,
      playerName: user.player_name || user.full_name,
      playerRating: user.player_rating != null ? Number(user.player_rating) : null,
      isPlayer: Boolean(user.player_id && user.role === 'PLAYER' && user.status === 'ACTIVE' && user.approval_status === 'APPROVED'),
      isOrganizer: user.role === 'ORGANIZER',
      isAdmin: user.role === 'ADMIN',
    };

    return next();
  } catch (err) {
    console.error('[SOCKET_AUTH_ERROR] Unexpected error during socket authentication:', err.message);
    const authErr = new Error('INTERNAL_AUTH_ERROR: Authentication service unavailable');
    authErr.data = { code: 'INTERNAL_AUTH_ERROR' };
    return next(authErr);
  }
};

export default socketAuthMiddleware;

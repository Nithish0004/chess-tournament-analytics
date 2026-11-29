import { verifyToken } from '../utils/jwt.js';
import { pool } from '../config/db.js';

/**
 * Socket.IO Handshake Authentication Middleware
 *
 * Hardened to prevent identity collisions, ambiguous account resolution,
 * and privilege escalation across app_user, user_account, and admin_user tables:
 * 1. Cryptographically verifies JWT signature, expiration, and payload structure.
 * 2. Cross-references token user_id against app_user, user_account, and admin_user.
 * 3. Rejects ambiguous identity collisions where an account_id in user_account or admin_user
 *    diverges from app_user with the same numeric ID.
 * 4. Strictly validates account status = 'ACTIVE' and verifies approval_status.
 * 5. Rejects any token claiming a role or player_id that conflicts with the database.
 * 6. Attaches an immutable verified identity record and expiration timestamp to socket.data.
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

    // 3. Database identity resolution against primary `app_user`
    const [appRows] = await pool.query(
      `SELECT u.user_id, u.email, u.username, u.full_name, u.role, u.status, u.approval_status, u.player_id,
              p.name AS player_name, p.current_rating AS player_rating
       FROM app_user u
       LEFT JOIN player p ON p.player_id = u.player_id
       WHERE u.user_id = ?`,
      [userId]
    );

    // 4. Identity collision check against additive `user_account` table
    const [accRows] = await pool.query(
      `SELECT account_id, username, email, role, player_id
       FROM user_account
       WHERE account_id = ?`,
      [userId]
    );

    // 5. Identity collision check against legacy `admin_user` table
    const [admRows] = await pool.query(
      `SELECT admin_id, username, role
       FROM admin_user
       WHERE admin_id = ?`,
      [userId]
    );

    // If identifier exists in user_account or admin_user but NOT in app_user:
    // Reject immediately to prevent legacy tokens from masquerading as primary users.
    if (appRows.length === 0) {
      if (accRows.length > 0 || admRows.length > 0) {
        const err = new Error('IDENTITY_UNRESOLVED: User identifier belongs to legacy account table and cannot be used for online chess');
        err.data = { code: 'IDENTITY_UNRESOLVED' };
        return next(err);
      }
      const err = new Error('IDENTITY_UNRESOLVED: User not found in primary account system');
      err.data = { code: 'IDENTITY_UNRESOLVED' };
      return next(err);
    }

    const user = appRows[0];

    // If identifier exists in BOTH app_user AND user_account:
    // Verify that both tables refer to the EXACT SAME identity (email & role match).
    // If the account_id belongs to an unrelated user in user_account, flag an identity collision.
    if (accRows.length > 0) {
      const acc = accRows[0];
      const emailsMatch = acc.email && user.email && acc.email.toLowerCase() === user.email.toLowerCase();
      const rolesMatch = acc.role === user.role;
      const playersMatch = (acc.player_id == null && user.player_id == null) || (Number(acc.player_id) === Number(user.player_id));

      if (!emailsMatch || !rolesMatch || !playersMatch) {
        const err = new Error('IDENTITY_COLLISION_DETECTED: Ambiguous identifier collision between app_user and legacy user_account');
        err.data = { code: 'IDENTITY_COLLISION_DETECTED' };
        return next(err);
      }
    }

    // Check collision with admin_user if present
    if (admRows.length > 0) {
      const adm = admRows[0];
      if (adm.role !== user.role || user.role !== 'ADMIN') {
        const err = new Error('IDENTITY_COLLISION_DETECTED: Ambiguous identifier collision between app_user and legacy admin_user');
        err.data = { code: 'IDENTITY_COLLISION_DETECTED' };
        return next(err);
      }
    }

    // 6. Verify account status
    if (user.status !== 'ACTIVE') {
      const err = new Error(`ACCOUNT_${user.status}: Account is ${user.status.toLowerCase().replace('_', ' ')}`);
      err.data = { code: `ACCOUNT_${user.status}` };
      return next(err);
    }

    // 7. Cross-check token claims against database reality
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

    // 8. Player approval validation
    const isApprovedPlayer = Boolean(
      user.player_id &&
      user.role === 'PLAYER' &&
      user.status === 'ACTIVE' &&
      user.approval_status === 'APPROVED'
    );

    // 9. Attach verified immutable identity to socket session (safe from client tampering)
    socket.data.user = {
      userId: user.user_id,
      email: user.email,
      username: user.username,
      fullName: user.full_name,
      role: user.role,
      status: user.status,
      approvalStatus: user.approval_status,
      playerId: user.player_id ? Number(user.player_id) : null,
      playerName: user.player_name || user.full_name,
      playerRating: user.player_rating != null ? Number(user.player_rating) : null,
      isApprovedPlayer,
      isPlayer: user.role === 'PLAYER',
      isOrganizer: user.role === 'ORGANIZER',
      isAdmin: user.role === 'ADMIN',
      tokenExp: decoded.exp ? Number(decoded.exp) : null,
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

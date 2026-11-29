import express from 'express';
import { authMiddleware } from '../middleware/authMiddleware.js';
import { pool } from '../config/db.js';
import {
  createRoom,
  joinRoom,
  getMyRooms,
  getRoomDetails,
  getMyMatches,
  getMatchDetails,
  cancelRoom,
} from '../controllers/onlineChessController.js';

const router = express.Router();

/**
 * In-memory sliding-window rate limiters
 */
const creationAttempts = new Map(); // key: userId, val: Array of timestamps
const passwordAttempts = new Map(); // key: `${ip}_${roomId}`, val: Array of timestamps

const rateLimitRoomCreation = (req, res, next) => {
  const userId = req.user?.user_id;
  if (!userId) return next();

  const now = Date.now();
  const windowMs = 5 * 60 * 1000; // 5 minutes
  const maxAttempts = 15;

  const timestamps = creationAttempts.get(userId) || [];
  const valid = timestamps.filter((t) => now - t < windowMs);

  if (valid.length >= maxAttempts) {
    return res.status(429).json({
      error: 'Too many rooms created. Please wait a few minutes before creating another match.',
      code: 'RATE_LIMIT_EXCEEDED',
    });
  }

  valid.push(now);
  creationAttempts.set(userId, valid);
  next();
};

const rateLimitPasswordAttempts = (req, res, next) => {
  const ip = req.ip || req.connection?.remoteAddress || 'unknown';
  const roomId = req.params?.roomId || 'global';
  const key = `${ip}_${roomId}`;

  const now = Date.now();
  const windowMs = 60 * 1000; // 1 minute
  const maxAttempts = 8;

  const timestamps = passwordAttempts.get(key) || [];
  const valid = timestamps.filter((t) => now - t < windowMs);

  if (valid.length >= maxAttempts) {
    return res.status(429).json({
      error: 'Too many incorrect password attempts. Please wait 60 seconds before trying again.',
      code: 'RATE_LIMIT_EXCEEDED',
    });
  }

  valid.push(now);
  passwordAttempts.set(key, valid);
  next();
};

/**
 * Hardened Active Player Middleware (Phase 2.1 identity-collision check)
 * Requires an active, approved account in `app_user` with a valid linked `player_id`.
 */
export const requireActivePlayer = async (req, res, next) => {
  try {
    const user = req.user;
    if (!user || !user.user_id) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const userId = Number(user.user_id);

    // 1. Re-verify user in primary app_user
    const [appRows] = await pool.query(
      `SELECT u.user_id, u.email, u.role, u.status, u.approval_status, u.player_id,
              p.player_id AS verified_player_id
       FROM app_user u
       LEFT JOIN player p ON p.player_id = u.player_id
       WHERE u.user_id = ?`,
      [userId]
    );

    if (appRows.length === 0) {
      return res.status(403).json({
        error: 'User not found in primary account system',
        code: 'ACCOUNT_INVALID',
      });
    }

    const primaryUser = appRows[0];

    // 2. Identity collision check against additive user_account
    const [accRows] = await pool.query(
      'SELECT account_id, username, email, role, player_id FROM user_account WHERE account_id = ?',
      [userId]
    );

    if (accRows.length > 0) {
      const acc = accRows[0];
      const emailsMatch = acc.email && primaryUser.email && acc.email.toLowerCase() === primaryUser.email.toLowerCase();
      const rolesMatch = acc.role === primaryUser.role;
      const playersMatch = (acc.player_id == null && primaryUser.player_id == null) ||
        (Number(acc.player_id) === Number(primaryUser.player_id));

      if (!emailsMatch || !rolesMatch || !playersMatch) {
        return res.status(403).json({
          error: 'IDENTITY_COLLISION_DETECTED: Ambiguous identifier collision between app_user and legacy account',
          code: 'IDENTITY_COLLISION_DETECTED',
        });
      }
    }

    // 3. Status checks
    if (primaryUser.status !== 'ACTIVE') {
      return res.status(403).json({
        error: `Account is ${primaryUser.status.toLowerCase().replace('_', ' ')}`,
        code: primaryUser.status,
      });
    }

    if (primaryUser.approval_status !== 'APPROVED') {
      return res.status(403).json({
        error: 'Your account is pending administrator approval before you can access online gameplay',
        code: primaryUser.approval_status,
      });
    }

    // 4. Player validation
    const playerId = Number(primaryUser.verified_player_id);
    if (!Number.isInteger(playerId) || playerId <= 0) {
      return res.status(403).json({
        error: 'Online chess requires an active player profile linked to your account',
        code: 'PLAYER_PROFILE_REQUIRED',
      });
    }

    // Ensure req.user has the fresh verified player_id
    req.user.player_id = playerId;
    req.user.role = primaryUser.role;
    req.user.status = primaryUser.status;
    req.user.approval_status = primaryUser.approval_status;

    next();
  } catch (err) {
    next(err);
  }
};

// All routes require standard authentication
router.use(authMiddleware);

// Casual Room Endpoints
router.post('/rooms', requireActivePlayer, rateLimitRoomCreation, createRoom);
router.post('/rooms/:roomId/join', requireActivePlayer, rateLimitPasswordAttempts, joinRoom);
router.get('/rooms/me', requireActivePlayer, getMyRooms);
router.get('/rooms/:roomId', getRoomDetails);
router.post('/rooms/:roomId/cancel', requireActivePlayer, cancelRoom);

// Casual Match History Endpoints
router.get('/matches/me', requireActivePlayer, getMyMatches);
router.get('/matches/:matchId', getMatchDetails);

export default router;

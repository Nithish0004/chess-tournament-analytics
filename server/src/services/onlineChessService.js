import crypto from 'crypto';
import bcrypt from 'bcrypt';
import { pool } from '../config/db.js';
import { logAudit } from '../utils/auditLogger.js';

/**
 * Online Chess Persistence Service
 *
 * Implements strict, parameterized, secure MySQL data-access methods for:
 * - online_room
 * - online_match
 * - chess_move
 * - official tournament fixtures & multi-process safe result synchronization
 */

/**
 * 1. Find an online room by its room_id.
 * By default, password_hash is NEVER returned to callers or clients.
 *
 * @param {string} roomId
 * @param {object} options
 * @param {boolean} [options.includePasswordHash=false]
 * @returns {Promise<object|null>}
 */
export async function getRoomById(roomId, { includePasswordHash = false } = {}) {
  if (!roomId || typeof roomId !== 'string') return null;

  const [rows] = await pool.query(
    `SELECT r.room_id, r.room_type, r.game_id, r.created_by,
            ${includePasswordHash ? 'r.password_hash,' : ''}
            r.white_player_id, r.black_player_id, r.status,
            r.initial_time_seconds, r.increment_seconds,
            r.created_at, r.expires_at,
            wp.name AS white_player_name, wp.current_rating AS white_player_rating,
            bp.name AS black_player_name, bp.current_rating AS black_player_rating,
            u.full_name AS creator_name
     FROM online_room r
     LEFT JOIN player wp ON wp.player_id = r.white_player_id
     LEFT JOIN player bp ON bp.player_id = r.black_player_id
     LEFT JOIN app_user u ON u.user_id = r.created_by
     WHERE r.room_id = ?
     LIMIT 1`,
    [roomId.trim()]
  );

  return rows[0] || null;
}

/**
 * 2. Find a tournament online room by official tournament game_id.
 *
 * @param {number} gameId
 * @returns {Promise<object|null>}
 */
export async function getTournamentRoomByGameId(gameId) {
  const gId = Number(gameId);
  if (!Number.isInteger(gId) || gId <= 0) return null;

  const [rows] = await pool.query(
    `SELECT r.room_id, r.room_type, r.game_id, r.created_by,
            r.white_player_id, r.black_player_id, r.status,
            r.initial_time_seconds, r.increment_seconds,
            r.created_at, r.expires_at,
            wp.name AS white_player_name, wp.current_rating AS white_player_rating,
            bp.name AS black_player_name, bp.current_rating AS black_player_rating
     FROM online_room r
     LEFT JOIN player wp ON wp.player_id = r.white_player_id
     LEFT JOIN player bp ON bp.player_id = r.black_player_id
     WHERE r.game_id = ? AND r.room_type = 'TOURNAMENT'
     LIMIT 1`,
    [gId]
  );

  return rows[0] || null;
}

/**
 * 3. Retrieve authorized room participants and permission scopes.
 *
 * @param {string} roomId
 * @returns {Promise<object|null>}
 */
export async function getAuthorizedParticipants(roomId) {
  if (!roomId || typeof roomId !== 'string') return null;

  const [rows] = await pool.query(
    `SELECT r.room_id, r.room_type, r.game_id, r.created_by,
            r.white_player_id, r.black_player_id, r.status AS room_status,
            g.round_id, tr.tournament_id, t.created_by AS tournament_creator_id
     FROM online_room r
     LEFT JOIN game g ON g.game_id = r.game_id
     LEFT JOIN tournament_round tr ON tr.round_id = g.round_id
     LEFT JOIN tournament t ON t.tournament_id = tr.tournament_id
     WHERE r.room_id = ?
     LIMIT 1`,
    [roomId.trim()]
  );

  if (rows.length === 0) return null;
  const row = rows[0];

  return {
    roomId: row.room_id,
    roomType: row.room_type,
    gameId: row.game_id,
    roomCreatorId: row.created_by,
    whitePlayerId: row.white_player_id,
    blackPlayerId: row.black_player_id,
    roomStatus: row.room_status,
    tournamentId: row.tournament_id,
    tournamentCreatorId: row.tournament_creator_id,
    isParticipant(playerId) {
      if (!playerId) return false;
      return playerId === row.white_player_id || playerId === row.black_player_id;
    },
    isOverseer(userId, role) {
      if (role === 'ADMIN') return true;
      if (role === 'ORGANIZER' && row.tournament_creator_id && Number(userId) === Number(row.tournament_creator_id)) {
        return true;
      }
      return false;
    },
  };
}

/**
 * 4. Retrieve online match record by room_id.
 *
 * @param {string} roomId
 * @returns {Promise<object|null>}
 */
export async function getMatchByRoomId(roomId) {
  if (!roomId || typeof roomId !== 'string') return null;

  const [rows] = await pool.query(
    `SELECT m.match_id, m.room_id, m.white_player_id, m.black_player_id,
            m.status, m.outcome, m.end_reason, m.current_fen, m.pgn,
            m.white_time_ms, m.black_time_ms, m.active_color, m.clock_updated_at,
            m.result_synced, m.started_at, m.ended_at,
            wp.name AS white_player_name, bp.name AS black_player_name
     FROM online_match m
     JOIN player wp ON wp.player_id = m.white_player_id
     JOIN player bp ON bp.player_id = m.black_player_id
     WHERE m.room_id = ?
     LIMIT 1`,
    [roomId.trim()]
  );

  return rows[0] || null;
}

/**
 * 5. Retrieve combined match and room state for engine synchronization.
 *
 * @param {string} roomId
 * @returns {Promise<object|null>}
 */
export async function getMatchState(roomId) {
  if (!roomId || typeof roomId !== 'string') return null;

  const [roomRows] = await pool.query(
    `SELECT room_id, room_type, game_id, white_player_id, black_player_id,
            status AS room_status, initial_time_seconds, increment_seconds
     FROM online_room
     WHERE room_id = ?`,
    [roomId.trim()]
  );

  if (roomRows.length === 0) return null;
  const room = roomRows[0];

  const match = await getMatchByRoomId(roomId);

  let moveCount = 0;
  if (match) {
    const [cntRows] = await pool.query(
      'SELECT COUNT(*) AS total_plies FROM chess_move WHERE match_id = ?',
      [match.match_id]
    );
    moveCount = Number(cntRows[0]?.total_plies || 0);
  }

  return {
    room,
    match,
    totalPlies: moveCount,
  };
}

/**
 * 6. Retrieve ordered chess move history by match_id.
 *
 * @param {number|string} matchId
 * @returns {Promise<Array<object>>}
 */
export async function getMoveHistory(matchId) {
  const mId = Number(matchId);
  if (!Number.isInteger(mId) || mId <= 0) return [];

  const [rows] = await pool.query(
    `SELECT cm.move_id, cm.match_id, cm.player_id, cm.ply_no,
            cm.from_square, cm.to_square, cm.san, cm.promotion,
            cm.fen_after, cm.time_remaining_ms, cm.played_at,
            p.name AS player_name
     FROM chess_move cm
     JOIN player p ON p.player_id = cm.player_id
     WHERE cm.match_id = ?
     ORDER BY cm.ply_no ASC`,
    [mId]
  );

  return rows;
}

/**
 * 7. Retrieve official tournament game details and check if official result exists.
 *
 * @param {number} gameId
 * @returns {Promise<object|null>}
 */
export async function getOfficialTournamentGameDetails(gameId) {
  const gId = Number(gameId);
  if (!Number.isInteger(gId) || gId <= 0) return null;

  const [rows] = await pool.query(
    `SELECT g.game_id, g.round_id, g.board_no, g.status AS game_status,
            g.white_player_id, wp.name AS white_player_name, wp.current_rating AS white_player_rating,
            g.black_player_id, bp.name AS black_player_name, bp.current_rating AS black_player_rating,
            tr.round_no, tr.tournament_id, tr.status AS round_status,
            t.name AS tournament_name, t.format AS tournament_format, t.status AS tournament_status,
            res.outcome AS official_outcome, res.recorded_at AS official_recorded_at,
            res.is_upset AS official_is_upset
     FROM game g
     JOIN player wp ON wp.player_id = g.white_player_id
     JOIN player bp ON bp.player_id = g.black_player_id
     JOIN tournament_round tr ON tr.round_id = g.round_id
     JOIN tournament t ON t.tournament_id = tr.tournament_id
     LEFT JOIN result res ON res.game_id = g.game_id
     WHERE g.game_id = ?
     LIMIT 1`,
    [gId]
  );

  return rows[0] || null;
}

/**
 * 8. Identify completed official matches pending result synchronization.
 *
 * @returns {Promise<Array<object>>}
 */
export async function getPendingResultSyncMatches() {
  const [rows] = await pool.query(
    `SELECT m.match_id, m.room_id, r.game_id, m.white_player_id, m.black_player_id,
            m.outcome, m.end_reason, m.ended_at, m.result_synced,
            res.outcome AS existing_official_outcome,
            t.tournament_id, t.name AS tournament_name
     FROM online_match m
     JOIN online_room r ON r.room_id = m.room_id
     JOIN game g ON g.game_id = r.game_id
     JOIN tournament_round tr ON tr.round_id = g.round_id
     JOIN tournament t ON t.tournament_id = tr.tournament_id
     LEFT JOIN result res ON res.game_id = r.game_id
     WHERE r.room_type = 'TOURNAMENT'
       AND r.game_id IS NOT NULL
       AND m.status = 'COMPLETED'
       AND m.result_synced = FALSE
     ORDER BY m.ended_at ASC`
  );

  return rows;
}

/**
 * 9. Atomically persist a validated chess ply and updated clock state in a single transaction.
 *
 * @param {object} params
 * @returns {Promise<{ success: boolean, moveId?: number, error?: string }>}
 */
export async function persistMoveTransaction(params) {
  const {
    matchId,
    playerId,
    plyNo,
    fromSquare,
    toSquare,
    san,
    promotion = null,
    fenAfter,
    timeRemainingMs,
    whiteTimeMs,
    blackTimeMs,
    activeColor,
    pgn = null,
    clockUpdatedAt = new Date(),
  } = params;

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // Verify sequential ply order
    const [lastPlyRows] = await conn.query(
      'SELECT ply_no FROM chess_move WHERE match_id = ? ORDER BY ply_no DESC LIMIT 1 FOR UPDATE',
      [matchId]
    );
    const expectedPly = (lastPlyRows[0]?.ply_no || 0) + 1;

    if (plyNo !== expectedPly) {
      await conn.rollback();
      return {
        success: false,
        error: `INVALID_PLY_SEQUENCE: Expected ply ${expectedPly}, got ${plyNo}`,
      };
    }

    // Insert ply (guarded by uq_match_ply constraint)
    const [moveResult] = await conn.query(
      `INSERT INTO chess_move (
        match_id, player_id, ply_no, from_square, to_square,
        san, promotion, fen_after, time_remaining_ms, played_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(3))`,
      [
        matchId,
        playerId,
        plyNo,
        fromSquare,
        toSquare,
        san,
        promotion,
        fenAfter,
        timeRemainingMs,
      ]
    );

    // Update match state
    await conn.query(
      `UPDATE online_match
       SET current_fen = ?,
           pgn = COALESCE(?, pgn),
           white_time_ms = ?,
           black_time_ms = ?,
           active_color = ?,
           clock_updated_at = ?
       WHERE match_id = ?`,
      [
        fenAfter,
        pgn,
        whiteTimeMs,
        blackTimeMs,
        activeColor,
        clockUpdatedAt,
        matchId,
      ]
    );

    await conn.commit();
    return { success: true, moveId: moveResult.insertId };
  } catch (err) {
    await conn.rollback();
    return { success: false, error: err.message };
  } finally {
    conn.release();
  }
}

/**
 * 10. Database-Backed Tournament Result Synchronization Interface
 *
 * Uses MySQL Advisory Locks (GET_LOCK/RELEASE_LOCK) on a dedicated pooled connection
 * to guarantee strict serialization across multiple server processes.
 *
 * Implements the mandatory 10-step synchronization design:
 * 1. Checks match and official room eligibility.
 * 2. Serializes synchronization attempts per official game_id via MySQL advisory lock.
 * 3. Re-checks result table AFTER lock acquisition.
 * 4. Detects conflicts without silently overwriting (logs audit conflict).
 * 5. Calls stored procedure CALL record_result() (only outside dryRun mode).
 * 6. Verifies verified database result before setting result_synced = TRUE.
 * 7. Reliably releases lock and connection in nested try/finally blocks.
 *
 * NOTE: dryRun defaults to true in Phase 2/2.1 to guarantee zero execution against live tournament data.
 *
 * @param {number|string} matchId
 * @param {object} [options]
 * @param {boolean} [options.dryRun=true]
 * @returns {Promise<{ success: boolean, synced: boolean, message: string }>}
 */
export async function syncTournamentResult(matchId, { dryRun = true } = {}) {
  const mId = Number(matchId);
  if (!Number.isInteger(mId) || mId <= 0) {
    return { success: false, synced: false, message: 'Invalid matchId provided.' };
  }

  // 1. Fetch match and associated official room
  const [matchRows] = await pool.query(
    `SELECT m.match_id, m.room_id, m.status, m.outcome, m.end_reason, m.result_synced,
            r.room_type, r.game_id
     FROM online_match m
     JOIN online_room r ON r.room_id = m.room_id
     WHERE m.match_id = ?`,
    [mId]
  );

  if (matchRows.length === 0) {
    return { success: false, synced: false, message: 'Online match not found.' };
  }

  const match = matchRows[0];

  // Casual matches must NEVER invoke record_result or sync with official tournament tables
  if (match.room_type !== 'TOURNAMENT' || !match.game_id) {
    return {
      success: true,
      synced: false,
      message: 'Match is CASUAL. Stored procedure record_result is bypassed.',
    };
  }

  if (match.status !== 'COMPLETED') {
    return {
      success: false,
      synced: false,
      message: 'Match is not in COMPLETED status.',
    };
  }

  if (match.result_synced) {
    return {
      success: true,
      synced: true,
      message: 'Result already synchronized.',
    };
  }

  const gameId = match.game_id;
  const lockName = `chesstourn_sync_game_${gameId}`;

  // 2. Multi-Process Safe Synchronization via MySQL Advisory Lock
  const conn = await pool.getConnection();
  let lockAcquired = false;
  let lockReleased = false;

  try {
    const [lockRes] = await conn.query('SELECT GET_LOCK(?, 5) AS acquired', [lockName]);
    lockAcquired = lockRes[0]?.acquired === 1;

    if (!lockAcquired) {
      return {
        success: false,
        synced: false,
        message: `LOCK_TIMEOUT: Could not acquire synchronization lock for game ${gameId}. Another process is synchronizing.`,
      };
    }

    try {
      // If dryRun mode (Phase 2/Phase 3), guarantee zero database mutations
      if (dryRun) {
        return {
          success: true,
          synced: false,
          message: 'Dry run: Prepared CALL record_result invocation without execution or state mutations.',
        };
      }

      // 3. Re-check whether an official result already exists in the result table AFTER acquiring lock
      const [resRows] = await conn.query(
        'SELECT game_id, outcome, is_upset, recorded_at FROM result WHERE game_id = ?',
        [gameId]
      );

      if (resRows.length > 0) {
        const existing = resRows[0];
        // Conflict check: never silently overwrite
        if (existing.outcome !== match.outcome) {
          await logAudit({
            actor_user_id: 1, // System
            action: 'RESULT_SYNC_CONFLICT',
            entity: 'GAME',
            entity_id: gameId,
            details: {
              match_id: match.match_id,
              authoritative_online_outcome: match.outcome,
              existing_official_outcome: existing.outcome,
            },
          });

          return {
            success: false,
            synced: false,
            message: `RESULT_CONFLICT: Existing official outcome (${existing.outcome}) conflicts with online match outcome (${match.outcome}). Manual arbiter review required.`,
          };
        }

        // Existing matches authoritative outcome -> mark synced
        await conn.query(
          'UPDATE online_match SET result_synced = TRUE WHERE match_id = ?',
          [match.match_id]
        );

        return {
          success: true,
          synced: true,
          message: 'Official result verified matching; result_synced confirmed TRUE.',
        };
      }

      // 4. Execute the existing stored procedure (manages its own atomic transaction)
      await conn.query('CALL record_result(?, ?)', [gameId, match.outcome]);

      // 5. Verify the official result after execution
      const [verifyRows] = await conn.query(
        'SELECT game_id, outcome FROM result WHERE game_id = ?',
        [gameId]
      );

      if (verifyRows.length === 0 || verifyRows[0].outcome !== match.outcome) {
        return {
          success: false,
          synced: false,
          message: 'VERIFICATION_FAILED: Official result could not be verified after procedure execution.',
        };
      }

      // 6. Set result_synced = TRUE only after verification succeeds
      await conn.query(
        'UPDATE online_match SET result_synced = TRUE WHERE match_id = ?',
        [match.match_id]
      );

      return {
        success: true,
        synced: true,
        message: 'Official tournament result recorded and verified successfully.',
      };
    } finally {
      // Always attempt to release advisory lock on the exact same connection
      try {
        const [rel] = await conn.query('SELECT RELEASE_LOCK(?) AS released', [lockName]);
        lockReleased = rel[0]?.released === 1;
      } catch (relErr) {
        console.error(`[LOCK_RELEASE_ERROR] Failed to execute RELEASE_LOCK for ${lockName}:`, relErr.message);
      }
    }
  } finally {
    // If the lock was acquired but failed to release cleanly, destroy the connection
    // to force MySQL server-side lock release and prevent connection pool contamination.
    if (lockAcquired && !lockReleased) {
      console.warn(`[DESTROY_CONNECTION] Lock ${lockName} was not cleanly released. Destroying connection.`);
      conn.destroy();
    } else {
      conn.release();
    }
  }
}

/**
 * Diagnostic helper to test advisory lock acquisition and release
 */
export async function testAdvisoryLock(lockKey = 'test_lock') {
  const lockName = `chesstourn_diag_${lockKey}`;
  const conn = await pool.getConnection();
  let acquired = false;
  let released = false;
  try {
    const [acq] = await conn.query('SELECT GET_LOCK(?, 2) AS acquired', [lockName]);
    acquired = acq[0]?.acquired === 1;

    if (acquired) {
      const [rel] = await conn.query('SELECT RELEASE_LOCK(?) AS released', [lockName]);
      released = rel[0]?.released === 1;
    }

    return { acquired, released };
  } finally {
    if (acquired && !released) {
      conn.destroy();
    } else {
      conn.release();
    }
  }
}

/**
 * 12. Create a private casual online chess room.
 */
export async function createCasualRoom({
  creatorUserId,
  creatorPlayerId,
  password,
  initialTimeSeconds = 600,
  incrementSeconds = 5,
}) {
  const userId = Number(creatorUserId);
  const playerId = Number(creatorPlayerId);

  if (!Number.isInteger(userId) || userId <= 0) {
    const err = new Error('VALIDATION_ERROR: Invalid creator user identifier');
    err.status = 400;
    throw err;
  }

  if (!Number.isInteger(playerId) || playerId <= 0) {
    const err = new Error('VALIDATION_ERROR: User must have a valid linked player profile to create a room');
    err.status = 400;
    throw err;
  }

  if (!password || typeof password !== 'string' || password.trim().length < 4 || password.trim().length > 64) {
    const err = new Error('VALIDATION_ERROR: Room password must be between 4 and 64 characters');
    err.status = 400;
    throw err;
  }

  const initialSec = Number(initialTimeSeconds);
  const incSec = Number(incrementSeconds);

  if (!Number.isInteger(initialSec) || initialSec < 60 || initialSec > 7200) {
    const err = new Error('VALIDATION_ERROR: Initial time must be between 60 seconds (1 min) and 7200 seconds (120 mins)');
    err.status = 400;
    throw err;
  }

  if (!Number.isInteger(incSec) || incSec < 0 || incSec > 60) {
    const err = new Error('VALIDATION_ERROR: Increment must be between 0 and 60 seconds');
    err.status = 400;
    throw err;
  }

  let roomId;
  let attempts = 0;
  while (attempts < 5) {
    const randomHex = crypto.randomBytes(4).toString('hex').toUpperCase();
    const candidateId = `CR-${randomHex.slice(0, 4)}-${randomHex.slice(4, 8)}`;
    const [existing] = await pool.query('SELECT room_id FROM online_room WHERE room_id = ?', [candidateId]);
    if (existing.length === 0) {
      roomId = candidateId;
      break;
    }
    attempts++;
  }

  if (!roomId) {
    const err = new Error('INTERNAL_ERROR: Failed to generate unique room identifier');
    err.status = 500;
    throw err;
  }

  const passwordHash = await bcrypt.hash(password.trim(), 10);

  await pool.query(
    `INSERT INTO online_room (
      room_id, room_type, game_id, created_by, password_hash,
      white_player_id, black_player_id, status,
      initial_time_seconds, increment_seconds,
      created_at, expires_at
    ) VALUES (?, 'CASUAL', NULL, ?, ?, ?, NULL, 'WAITING', ?, ?, NOW(), DATE_ADD(NOW(), INTERVAL 24 HOUR))`,
    [roomId, userId, passwordHash, playerId, initialSec, incSec]
  );

  return {
    roomId,
    roomType: 'CASUAL',
    createdBy: userId,
    whitePlayerId: playerId,
    blackPlayerId: null,
    status: 'WAITING',
    initialTimeSeconds: initialSec,
    incrementSeconds: incSec,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
  };
}

/**
 * 13. Join an existing private casual room with password verification and seat allocation.
 */
export async function joinCasualRoom({
  roomId,
  password,
  joiningUserId,
  joiningPlayerId,
}) {
  if (!roomId || typeof roomId !== 'string') {
    const err = new Error('VALIDATION_ERROR: Room identifier is required');
    err.status = 400;
    throw err;
  }

  if (!password || typeof password !== 'string') {
    const err = new Error('VALIDATION_ERROR: Room password is required');
    err.status = 400;
    throw err;
  }

  const cleanRoomId = roomId.trim();
  const userId = Number(joiningUserId);
  const playerId = Number(joiningPlayerId);

  if (!Number.isInteger(userId) || userId <= 0 || !Number.isInteger(playerId) || playerId <= 0) {
    const err = new Error('VALIDATION_ERROR: Active player account required');
    err.status = 400;
    throw err;
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [rows] = await conn.query(
      `SELECT room_id, room_type, game_id, created_by, password_hash,
              white_player_id, black_player_id, status,
              initial_time_seconds, increment_seconds,
              created_at, expires_at
       FROM online_room
       WHERE room_id = ?
       FOR UPDATE`,
      [cleanRoomId]
    );

    if (rows.length === 0) {
      const err = new Error('ROOM_NOT_FOUND: Room does not exist or has been removed');
      err.status = 404;
      throw err;
    }

    const room = rows[0];

    if (room.room_type !== 'CASUAL') {
      const err = new Error('INVALID_ROOM_TYPE: This endpoint is only for casual chess rooms');
      err.status = 400;
      throw err;
    }

    if (room.status === 'CANCELLED') {
      const err = new Error('ROOM_CANCELLED: This room was cancelled by the host');
      err.status = 410;
      throw err;
    }

    if (room.status === 'EXPIRED' || (room.expires_at && new Date(room.expires_at) < new Date())) {
      if (room.status !== 'EXPIRED') {
        await conn.query("UPDATE online_room SET status = 'EXPIRED' WHERE room_id = ?", [cleanRoomId]);
      }
      const err = new Error('ROOM_EXPIRED: This room has expired');
      err.status = 410;
      throw err;
    }

    const passwordMatch = await bcrypt.compare(password.trim(), room.password_hash || '');
    if (!passwordMatch) {
      const err = new Error('INVALID_PASSWORD: Incorrect password for this private room');
      err.status = 401;
      throw err;
    }

    // Creator re-entry as White
    if (Number(room.white_player_id) === playerId) {
      await conn.commit();
      return {
        roomId: room.room_id,
        assignedColor: 'white',
        status: room.status,
        initialTimeSeconds: room.initial_time_seconds,
        incrementSeconds: room.increment_seconds,
        isCreator: true,
        message: 'Re-entering as White',
      };
    }

    // Opponent re-entry as Black
    if (Number(room.black_player_id) === playerId) {
      await conn.commit();
      return {
        roomId: room.room_id,
        assignedColor: 'black',
        status: room.status,
        initialTimeSeconds: room.initial_time_seconds,
        incrementSeconds: room.increment_seconds,
        isCreator: false,
        message: 'Re-entering as Black',
      };
    }

    // Prevent self-play (Creator claiming Black seat)
    if (Number(room.created_by) === userId || Number(room.white_player_id) === playerId) {
      const err = new Error('SELF_PLAY_PREVENTED: You cannot join your own room as an opponent');
      err.status = 400;
      throw err;
    }

    // Seat is available for Black
    if (room.black_player_id === null) {
      await conn.query(
        "UPDATE online_room SET black_player_id = ?, status = 'READY' WHERE room_id = ?",
        [playerId, cleanRoomId]
      );
      await conn.commit();

      return {
        roomId: room.room_id,
        assignedColor: 'black',
        status: 'READY',
        initialTimeSeconds: room.initial_time_seconds,
        incrementSeconds: room.increment_seconds,
        isCreator: false,
        message: 'Successfully joined room as Black',
      };
    }

    // Room full
    const err = new Error('ROOM_FULL: Room already has two assigned players');
    err.status = 409;
    throw err;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/**
 * 14. Retrieve casual rooms created by or joined by the authenticated player.
 */
export async function getPlayerRooms(playerId, userId) {
  const pId = Number(playerId);
  const uId = Number(userId);
  if (!Number.isInteger(pId) || pId <= 0) return [];

  const [rows] = await pool.query(
    `SELECT r.room_id, r.room_type, r.created_by, r.status,
            r.white_player_id, r.black_player_id,
            r.initial_time_seconds, r.increment_seconds,
            r.created_at, r.expires_at,
            wp.name AS white_player_name, wp.current_rating AS white_player_rating,
            bp.name AS black_player_name, bp.current_rating AS black_player_rating,
            m.match_id, m.status AS match_status, m.outcome, m.end_reason
     FROM online_room r
     LEFT JOIN player wp ON wp.player_id = r.white_player_id
     LEFT JOIN player bp ON bp.player_id = r.black_player_id
     LEFT JOIN online_match m ON m.room_id = r.room_id
     WHERE (r.white_player_id = ? OR r.black_player_id = ? OR r.created_by = ?)
       AND r.room_type = 'CASUAL'
     ORDER BY r.created_at DESC
     LIMIT 50`,
    [pId, pId, uId]
  );

  return rows.map((r) => {
    const isCreator = Number(r.created_by) === uId;
    const isWhite = Number(r.white_player_id) === pId;
    const isBlack = Number(r.black_player_id) === pId;
    const opponentName = isWhite ? r.black_player_name : r.white_player_name;
    const opponentRating = isWhite ? r.black_player_rating : r.white_player_rating;

    return {
      roomId: r.room_id,
      roomType: r.room_type,
      status: r.status,
      isCreator,
      myColor: isWhite ? 'white' : isBlack ? 'black' : null,
      opponentName: opponentName || (r.status === 'WAITING' ? 'Waiting for opponent...' : 'Unknown'),
      opponentRating: opponentRating || null,
      timeControl: {
        initialSeconds: r.initial_time_seconds,
        incrementSeconds: r.increment_seconds,
        name: `${Math.floor(r.initial_time_seconds / 60)}+${r.increment_seconds}`,
      },
      matchId: r.match_id || null,
      matchStatus: r.match_status || null,
      outcome: r.outcome || null,
      endReason: r.end_reason || null,
      createdAt: r.created_at,
      expiresAt: r.expires_at,
      canCancel: isCreator && r.status === 'WAITING',
    };
  });
}

/**
 * 15. Retrieve authorized room details for a participant or admin.
 */
export async function getRoomDetailsForUser(roomId, playerId, userId, userRole) {
  const room = await getRoomById(roomId, { includePasswordHash: false });
  if (!room) {
    const err = new Error('ROOM_NOT_FOUND: Room does not exist');
    err.status = 404;
    throw err;
  }

  const pId = Number(playerId);
  const uId = Number(userId);
  const isParticipant = (pId && (room.white_player_id === pId || room.black_player_id === pId)) || room.created_by === uId;
  const isAdmin = userRole === 'ADMIN';

  if (!isParticipant && !isAdmin) {
    return {
      roomId: room.room_id,
      roomType: room.room_type,
      status: room.status,
      isPasswordProtected: true,
      timeControl: {
        initialSeconds: room.initial_time_seconds,
        incrementSeconds: room.increment_seconds,
        name: `${Math.floor(room.initial_time_seconds / 60)}+${room.increment_seconds}`,
      },
    };
  }

  return {
    roomId: room.room_id,
    roomType: room.room_type,
    status: room.status,
    createdBy: room.created_by,
    creatorName: room.creator_name,
    whitePlayer: room.white_player_id
      ? { playerId: room.white_player_id, name: room.white_player_name, rating: room.white_player_rating }
      : null,
    blackPlayer: room.black_player_id
      ? { playerId: room.black_player_id, name: room.black_player_name, rating: room.black_player_rating }
      : null,
    timeControl: {
      initialSeconds: room.initial_time_seconds,
      incrementSeconds: room.increment_seconds,
      name: `${Math.floor(room.initial_time_seconds / 60)}+${room.increment_seconds}`,
    },
    createdAt: room.created_at,
    expiresAt: room.expires_at,
  };
}

/**
 * 16. Retrieve completed casual match history for a player (UNRATED).
 */
export async function getPlayerMatchHistory(playerId) {
  const pId = Number(playerId);
  if (!Number.isInteger(pId) || pId <= 0) return [];

  const [rows] = await pool.query(
    `SELECT m.match_id, m.room_id, m.status, m.outcome, m.end_reason,
            m.current_fen, m.started_at, m.ended_at,
            TIMESTAMPDIFF(SECOND, m.started_at, m.ended_at) AS duration_seconds,
            r.room_type, r.initial_time_seconds, r.increment_seconds,
            m.white_player_id, m.black_player_id,
            wp.name AS white_player_name, wp.current_rating AS white_player_rating,
            bp.name AS black_player_name, bp.current_rating AS black_player_rating,
            (SELECT COUNT(*) FROM chess_move cm WHERE cm.match_id = m.match_id) AS move_count
     FROM online_match m
     JOIN online_room r ON r.room_id = m.room_id
     LEFT JOIN player wp ON wp.player_id = m.white_player_id
     LEFT JOIN player bp ON bp.player_id = m.black_player_id
     WHERE (m.white_player_id = ? OR m.black_player_id = ?)
       AND r.room_type = 'CASUAL'
       AND m.status = 'COMPLETED'
     ORDER BY m.ended_at DESC
     LIMIT 50`,
    [pId, pId]
  );

  return rows.map((m) => {
    const isWhite = Number(m.white_player_id) === pId;
    const opponentName = isWhite ? m.black_player_name : m.white_player_name;
    const opponentRating = isWhite ? m.black_player_rating : m.white_player_rating;

    let result = 'draw';
    if (m.outcome === 'WHITE') {
      result = isWhite ? 'win' : 'loss';
    } else if (m.outcome === 'BLACK') {
      result = isWhite ? 'loss' : 'win';
    }

    return {
      matchId: m.match_id,
      roomId: m.room_id,
      roomType: 'CASUAL',
      isRated: false,
      userColor: isWhite ? 'white' : 'black',
      opponentName: opponentName || 'Opponent',
      opponentRating: opponentRating || 1500,
      result,
      outcome: m.outcome,
      endReason: m.end_reason,
      durationSeconds: m.duration_seconds || 0,
      timeControl: {
        initialSeconds: m.initial_time_seconds,
        incrementSeconds: m.increment_seconds,
        name: `${Math.floor(m.initial_time_seconds / 60)}+${m.increment_seconds}`,
      },
      moveCount: Number(m.move_count || 0),
      startedAt: m.started_at,
      endedAt: m.ended_at,
    };
  });
}

/**
 * 17. Retrieve full match details and move-by-move replay data for an authorized user.
 */
export async function getMatchDetailsForUser(matchId, playerId, userId, userRole) {
  const mId = Number(matchId);
  if (!Number.isInteger(mId) || mId <= 0) {
    const err = new Error('VALIDATION_ERROR: Invalid match identifier');
    err.status = 400;
    throw err;
  }

  const [matchRows] = await pool.query(
    `SELECT m.match_id, m.room_id, m.status, m.outcome, m.end_reason,
            m.current_fen, m.pgn, m.started_at, m.ended_at,
            m.white_player_id, m.black_player_id,
            TIMESTAMPDIFF(SECOND, m.started_at, m.ended_at) AS duration_seconds,
            r.room_type, r.initial_time_seconds, r.increment_seconds,
            wp.name AS white_player_name, wp.current_rating AS white_player_rating,
            bp.name AS black_player_name, bp.current_rating AS black_player_rating
     FROM online_match m
     JOIN online_room r ON r.room_id = m.room_id
     LEFT JOIN player wp ON wp.player_id = m.white_player_id
     LEFT JOIN player bp ON bp.player_id = m.black_player_id
     WHERE m.match_id = ?
     LIMIT 1`,
    [mId]
  );

  if (matchRows.length === 0) {
    const err = new Error('MATCH_NOT_FOUND: Match does not exist');
    err.status = 404;
    throw err;
  }

  const match = matchRows[0];
  const pId = Number(playerId);
  const isParticipant = (pId && (match.white_player_id === pId || match.black_player_id === pId));
  const isAdmin = userRole === 'ADMIN';

  if (!isParticipant && !isAdmin) {
    const err = new Error('FORBIDDEN: You are not authorized to view this match details');
    err.status = 403;
    throw err;
  }

  const [moves] = await pool.query(
    `SELECT move_id, ply_no, player_id, from_square, to_square, san, promotion, fen_after, time_remaining_ms
     FROM chess_move
     WHERE match_id = ?
     ORDER BY ply_no ASC`,
    [mId]
  );

  return {
    matchId: match.match_id,
    roomId: match.room_id,
    roomType: match.room_type,
    isRated: false,
    status: match.status,
    outcome: match.outcome,
    endReason: match.end_reason,
    pgn: match.pgn,
    finalFen: match.current_fen,
    durationSeconds: match.duration_seconds || 0,
    timeControl: {
      initialSeconds: match.initial_time_seconds,
      incrementSeconds: match.increment_seconds,
      name: `${Math.floor(match.initial_time_seconds / 60)}+${match.increment_seconds}`,
    },
    whitePlayer: {
      playerId: match.white_player_id,
      name: match.white_player_name,
      rating: match.white_player_rating,
    },
    blackPlayer: {
      playerId: match.black_player_id,
      name: match.black_player_name,
      rating: match.black_player_rating,
    },
    moves: moves.map((m) => ({
      plyNo: m.ply_no,
      playerId: m.player_id,
      from: m.from_square,
      to: m.to_square,
      san: m.san,
      promotion: m.promotion,
      fenAfter: m.fen_after,
      timeRemainingMs: m.time_remaining_ms,
    })),
    startedAt: match.started_at,
    endedAt: match.ended_at,
  };
}

/**
 * 18. Cancel an eligible waiting casual room.
 */
export async function cancelCasualRoom({ roomId, userId, playerId }) {
  if (!roomId || typeof roomId !== 'string') {
    const err = new Error('VALIDATION_ERROR: Room identifier required');
    err.status = 400;
    throw err;
  }

  const cleanRoomId = roomId.trim();
  const uId = Number(userId);

  const [result] = await pool.query(
    "UPDATE online_room SET status = 'CANCELLED' WHERE room_id = ? AND created_by = ? AND status = 'WAITING'",
    [cleanRoomId, uId]
  );

  if (result.affectedRows === 0) {
    const [room] = await pool.query('SELECT status, created_by FROM online_room WHERE room_id = ?', [cleanRoomId]);
    if (room.length === 0) {
      const err = new Error('ROOM_NOT_FOUND: Room does not exist');
      err.status = 404;
      throw err;
    }
    if (Number(room[0].created_by) !== uId) {
      const err = new Error('FORBIDDEN: Only the room creator may cancel this waiting room');
      err.status = 403;
      throw err;
    }
    const err = new Error(`CANNOT_CANCEL: Room is in ${room[0].status} state and cannot be cancelled`);
    err.status = 400;
    throw err;
  }

  return { success: true, message: 'Room cancelled successfully' };
}

/**
 * 18. Provision an official tournament online room for a scheduled game.
 *
 * Idempotent: If a room already exists for this gameId, returns the existing room.
 * Strict: Checks that the game is valid and not finished.
 * Inherits: initial_time_seconds and increment_seconds from the tournament.
 * Enforces: white_player_id, black_player_id, password_hash = NULL, room_type = 'TOURNAMENT'.
 * Multi-process safe: Catches ER_DUP_ENTRY and re-fetches existing room.
 *
 * @param {number} gameId
 * @param {number} createdByUserId
 * @param {object} [options]
 * @param {object} [options.conn] - Optional database connection (for transactions)
 * @returns {Promise<object>} Provisioned room details
 */
export async function provisionTournamentRoomForGame(gameId, createdByUserId, { conn = null } = {}) {
  const gId = Number(gameId);
  const uId = Number(createdByUserId);

  if (!Number.isInteger(gId) || gId <= 0) {
    const err = new Error('VALIDATION_ERROR: Invalid game identifier');
    err.status = 400;
    throw err;
  }

  const db = conn || pool;

  // 1. Check if room already exists
  const [existingRooms] = await db.query(
    `SELECT r.room_id, r.room_type, r.game_id, r.created_by,
            r.white_player_id, r.black_player_id, r.status,
            r.initial_time_seconds, r.increment_seconds,
            r.created_at, r.expires_at,
            wp.name AS white_player_name, wp.current_rating AS white_player_rating,
            bp.name AS black_player_name, bp.current_rating AS black_player_rating
     FROM online_room r
     LEFT JOIN player wp ON wp.player_id = r.white_player_id
     LEFT JOIN player bp ON bp.player_id = r.black_player_id
     WHERE r.game_id = ? AND r.room_type = 'TOURNAMENT'
     LIMIT 1`,
    [gId]
  );

  if (existingRooms.length > 0) {
    return existingRooms[0];
  }

  // 2. Fetch game details and tournament time control
  const [gameRows] = await db.query(
    `SELECT g.game_id, g.round_id, g.board_no, g.white_player_id, g.black_player_id, g.status AS game_status,
            tr.tournament_id, t.created_by AS tournament_creator_id,
            t.initial_time_seconds, t.increment_seconds
     FROM game g
     JOIN tournament_round tr ON tr.round_id = g.round_id
     JOIN tournament t ON t.tournament_id = tr.tournament_id
     WHERE g.game_id = ?
     LIMIT 1`,
    [gId]
  );

  if (gameRows.length === 0) {
    const err = new Error('GAME_NOT_FOUND: Scheduled official tournament game not found');
    err.status = 404;
    throw err;
  }

  const game = gameRows[0];
  if (game.game_status === 'FINISHED') {
    const err = new Error('GAME_ALREADY_FINISHED: Cannot provision online room for a concluded tournament fixture');
    err.status = 400;
    throw err;
  }

  if (!game.white_player_id || !game.black_player_id || game.white_player_id === game.black_player_id) {
    const err = new Error('INVALID_PAIRING: Game must have distinct assigned White and Black players');
    err.status = 400;
    throw err;
  }

  // Fallback creator: provided creatorUserId or tournament creator
  const creatorId = (Number.isInteger(uId) && uId > 0) ? uId : game.tournament_creator_id;
  const initialSeconds = Number(game.initial_time_seconds) || 600;
  const incrementSeconds = Number(game.increment_seconds) >= 0 ? Number(game.increment_seconds) : 5;

  // Generate unique room ID
  let roomId;
  let attempts = 0;
  while (attempts < 5) {
    const randomHex = crypto.randomBytes(4).toString('hex').toUpperCase();
    const candidateId = `TR-${gId}-${randomHex.slice(0, 4)}`;
    const [check] = await db.query('SELECT room_id FROM online_room WHERE room_id = ?', [candidateId]);
    if (check.length === 0) {
      roomId = candidateId;
      break;
    }
    attempts++;
  }

  if (!roomId) {
    roomId = `TR-${gId}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  }

  try {
    await db.query(
      `INSERT INTO online_room (
        room_id, room_type, game_id, created_by, password_hash,
        white_player_id, black_player_id, status,
        initial_time_seconds, increment_seconds,
        created_at, expires_at
      ) VALUES (?, 'TOURNAMENT', ?, ?, NULL, ?, ?, 'WAITING', ?, ?, NOW(), DATE_ADD(NOW(), INTERVAL 7 DAY))`,
      [roomId, gId, creatorId, game.white_player_id, game.black_player_id, initialSeconds, incrementSeconds]
    );

    return {
      room_id: roomId,
      room_type: 'TOURNAMENT',
      game_id: gId,
      created_by: creatorId,
      white_player_id: game.white_player_id,
      black_player_id: game.black_player_id,
      status: 'WAITING',
      initial_time_seconds: initialSeconds,
      increment_seconds: incrementSeconds,
      created_at: new Date().toISOString(),
      expires_at: null,
    };
  } catch (insertErr) {
    if (insertErr.code === 'ER_DUP_ENTRY') {
      const [retryRows] = await db.query(
        `SELECT r.room_id, r.room_type, r.game_id, r.created_by,
                r.white_player_id, r.black_player_id, r.status,
                r.initial_time_seconds, r.increment_seconds,
                r.created_at, r.expires_at
         FROM online_room r
         WHERE r.game_id = ? AND r.room_type = 'TOURNAMENT'
         LIMIT 1`,
        [gId]
      );
      if (retryRows.length > 0) {
        return retryRows[0];
      }
    }
    throw insertErr;
  }
}

export default {
  getRoomById,
  getTournamentRoomByGameId,
  getAuthorizedParticipants,
  getMatchByRoomId,
  getMatchState,
  getMoveHistory,
  getOfficialTournamentGameDetails,
  getPendingResultSyncMatches,
  persistMoveTransaction,
  syncTournamentResult,
  testAdvisoryLock,
  createCasualRoom,
  joinCasualRoom,
  getPlayerRooms,
  getRoomDetailsForUser,
  getPlayerMatchHistory,
  getMatchDetailsForUser,
  cancelCasualRoom,
  provisionTournamentRoomForGame,
};

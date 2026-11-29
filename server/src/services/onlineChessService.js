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
};

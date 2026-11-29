import { z } from 'zod';
import { pool } from '../config/db.js';
import { checkGameOwnership } from '../middleware/authMiddleware.js';
import { logAudit } from '../utils/auditLogger.js';
import { provisionTournamentRoomForGame } from '../services/onlineChessService.js';

export const recordResultSchema = z.object({
  outcome: z.enum(['WHITE', 'BLACK', 'DRAW'], {
    errorMap: () => ({ message: 'Outcome must be WHITE, BLACK, or DRAW' })
  })
});

export const recordGameResult = async (req, res, next) => {
  const { id: gameId } = req.params;
  const { outcome } = req.body;

  try {
    const isOwner = await checkGameOwnership(req, res, gameId);
    if (!isOwner) return;

    // Check if an online tournament match is currently live/in-progress
    const [activeOnlineMatches] = await pool.query(
      `SELECT m.match_id, m.status, r.room_id
       FROM online_match m
       JOIN online_room r ON r.room_id = m.room_id
       WHERE r.game_id = ? AND m.status = 'IN_PROGRESS'`,
      [gameId]
    );

    if (activeOnlineMatches.length > 0) {
      return res.status(409).json({
        error: 'MATCH_IN_PROGRESS',
        message: 'An online tournament match is currently in progress for this fixture. Results cannot be manually recorded while active.'
      });
    }

    // Record result strictly by executing the stored procedure
    await pool.query('CALL record_result(?, ?)', [gameId, outcome]);

    // Fetch the recorded result and details
    const [resultRows] = await pool.query(
      `SELECT r.game_id, r.outcome, r.is_upset, r.recorded_at,
              g.round_id, g.board_no, g.status AS game_status,
              wp.name AS white_player_name, wp.current_rating AS white_current_rating,
              bp.name AS black_player_name, bp.current_rating AS black_current_rating
       FROM result r
       JOIN game g ON g.game_id = r.game_id
       JOIN player wp ON wp.player_id = g.white_player_id
       JOIN player bp ON bp.player_id = g.black_player_id
       WHERE r.game_id = ?`,
      [gameId]
    );

    const [ratingHistoryRows] = await pool.query(
      `SELECT rh.player_id, p.name, rh.old_rating, rh.new_rating, rh.rating_change
       FROM rating_history rh
       JOIN player p ON p.player_id = rh.player_id
       WHERE rh.game_id = ?
       ORDER BY rh.history_id ASC`,
      [gameId]
    );

    await logAudit({
      actor_user_id: req.user.user_id,
      action: 'RECORD_RESULT',
      entity: 'GAME',
      entity_id: Number(gameId),
      details: { outcome, rating_changes: ratingHistoryRows }
    });

    return res.status(200).json({
      message: 'Result recorded successfully',
      result: resultRows[0],
      rating_changes: ratingHistoryRows
    });
  } catch (err) {
    next(err);
  }
};

export const getRecentResults = async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT g.game_id, tr.tournament_id, t.name AS tournament_name, tr.round_no, g.board_no,
              wp.player_id AS white_player_id, wp.name AS white_player_name, wp.current_rating AS white_current_rating,
              bp.player_id AS black_player_id, bp.name AS black_player_name, bp.current_rating AS black_current_rating,
              r.outcome, r.is_upset, r.recorded_at
       FROM result r
       JOIN game g ON g.game_id = r.game_id
       JOIN tournament_round tr ON tr.round_id = g.round_id
       JOIN tournament t ON t.tournament_id = tr.tournament_id
       ORDER BY r.recorded_at DESC
       LIMIT 10`
    );

    return res.json(rows);
  } catch (err) {
    next(err);
  }
};

export const getOrProvisionGameRoom = async (req, res, next) => {
  const { id: gameId } = req.params;
  const gId = Number(gameId);

  try {
    if (!Number.isInteger(gId) || gId <= 0) {
      return res.status(400).json({ error: 'Invalid game ID' });
    }

    const [gameRows] = await pool.query(
      `SELECT g.game_id, g.round_id, g.board_no, g.white_player_id, g.black_player_id, g.status AS game_status,
              tr.tournament_id, t.created_by AS tournament_creator_id,
              wp.name AS white_player_name, bp.name AS black_player_name
       FROM game g
       JOIN tournament_round tr ON tr.round_id = g.round_id
       JOIN tournament t ON t.tournament_id = tr.tournament_id
       LEFT JOIN player wp ON wp.player_id = g.white_player_id
       LEFT JOIN player bp ON bp.player_id = g.black_player_id
       WHERE g.game_id = ?`,
      [gId]
    );

    if (gameRows.length === 0) {
      return res.status(404).json({ error: 'Game not found' });
    }

    const game = gameRows[0];
    const user = req.user;
    const userPlayerId = user.player_id ? Number(user.player_id) : null;
    const isWhite = userPlayerId && userPlayerId === game.white_player_id;
    const isBlack = userPlayerId && userPlayerId === game.black_player_id;
    const isAdmin = user.role === 'ADMIN';
    const isOrganizer = user.role === 'ORGANIZER' && (Number(user.user_id) === Number(game.tournament_creator_id) || user.approval_status === 'APPROVED');

    if (!isWhite && !isBlack && !isAdmin && !isOrganizer) {
      return res.status(403).json({
        error: 'UNAUTHORIZED_TOURNAMENT_PARTICIPANT',
        message: 'Official tournament matches are private to assigned participants and arbiters.'
      });
    }

    const room = await provisionTournamentRoomForGame(gId, user.user_id);

    return res.json({
      roomId: room.room_id,
      roomType: 'TOURNAMENT',
      gameId: gId,
      status: room.status,
      whitePlayerId: room.white_player_id,
      blackPlayerId: room.black_player_id,
      whitePlayerName: game.white_player_name,
      blackPlayerName: game.black_player_name,
      initialTimeSeconds: room.initial_time_seconds,
      incrementSeconds: room.increment_seconds,
      isAssignedPlayer: Boolean(isWhite || isBlack),
      assignedColor: isWhite ? 'w' : isBlack ? 'b' : null,
      isOverseer: Boolean(!isWhite && !isBlack && (isAdmin || isOrganizer))
    });
  } catch (err) {
    next(err);
  }
};

export default {
  recordGameResult,
  getRecentResults,
  getOrProvisionGameRoom,
  recordResultSchema
};

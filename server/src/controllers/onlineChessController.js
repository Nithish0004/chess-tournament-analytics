import onlineChessService from '../services/onlineChessService.js';

/**
 * Online Chess Controller
 * Handles REST endpoints for casual room lifecycle and personal match history.
 */

export const createRoom = async (req, res, next) => {
  try {
    const { password, initialTimeSeconds, incrementSeconds } = req.body;
    const creatorUserId = req.user.user_id;
    const creatorPlayerId = req.user.player_id;

    const room = await onlineChessService.createCasualRoom({
      creatorUserId,
      creatorPlayerId,
      password,
      initialTimeSeconds,
      incrementSeconds,
    });

    res.status(201).json({
      success: true,
      room,
    });
  } catch (err) {
    next(err);
  }
};

export const joinRoom = async (req, res, next) => {
  try {
    const { roomId } = req.params;
    const { password } = req.body;
    const joiningUserId = req.user.user_id;
    const joiningPlayerId = req.user.player_id;

    const result = await onlineChessService.joinCasualRoom({
      roomId,
      password,
      joiningUserId,
      joiningPlayerId,
    });

    res.status(200).json({
      success: true,
      ...result,
    });
  } catch (err) {
    next(err);
  }
};

export const getMyRooms = async (req, res, next) => {
  try {
    const playerId = req.user.player_id;
    const userId = req.user.user_id;

    const rooms = await onlineChessService.getPlayerRooms(playerId, userId);

    res.status(200).json({
      success: true,
      rooms,
    });
  } catch (err) {
    next(err);
  }
};

export const getRoomDetails = async (req, res, next) => {
  try {
    const { roomId } = req.params;
    const playerId = req.user?.player_id;
    const userId = req.user?.user_id;
    const role = req.user?.role;

    const room = await onlineChessService.getRoomDetailsForUser(roomId, playerId, userId, role);

    res.status(200).json({
      success: true,
      room,
    });
  } catch (err) {
    next(err);
  }
};

export const getMyMatches = async (req, res, next) => {
  try {
    const playerId = req.user.player_id;

    const matches = await onlineChessService.getPlayerMatchHistory(playerId);

    res.status(200).json({
      success: true,
      matches,
    });
  } catch (err) {
    next(err);
  }
};

export const getMatchDetails = async (req, res, next) => {
  try {
    const { matchId } = req.params;
    const playerId = req.user?.player_id;
    const userId = req.user?.user_id;
    const role = req.user?.role;

    const match = await onlineChessService.getMatchDetailsForUser(matchId, playerId, userId, role);

    res.status(200).json({
      success: true,
      match,
    });
  } catch (err) {
    next(err);
  }
};

export const cancelRoom = async (req, res, next) => {
  try {
    const { roomId } = req.params;
    const userId = req.user.user_id;
    const playerId = req.user.player_id;

    const result = await onlineChessService.cancelCasualRoom({
      roomId,
      userId,
      playerId,
    });

    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
};

export default {
  createRoom,
  joinRoom,
  getMyRooms,
  getRoomDetails,
  getMyMatches,
  getMatchDetails,
  cancelRoom,
};

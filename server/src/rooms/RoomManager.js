import { pool } from '../config/db.js';
import { ChessRoom } from './ChessRoom.js';
import onlineChessService from '../services/onlineChessService.js';

/**
 * Room Manager: Central Lifecycle & In-Memory Registry for Online Chess Rooms
 *
 * Manages active ChessRoom instances, coordinates database hydration,
 * recovers active matches on server boot, and disposes of concluded rooms.
 */
export class RoomManager {
  constructor(io) {
    this.io = io;
    this.rooms = new Map(); // roomId -> ChessRoom instance
  }

  /**
   * Get an active room from memory
   */
  getRoom(roomId) {
    if (!roomId) return null;
    return this.rooms.get(roomId.trim()) || null;
  }

  /**
   * Get an active room or load it from the database if it exists.
   * Never creates arbitrary rooms for unknown room IDs.
   *
   * @param {string} roomId
   * @returns {Promise<ChessRoom|null>}
   */
  async getOrLoadRoom(roomId) {
    if (!roomId || typeof roomId !== 'string') return null;
    const cleanId = roomId.trim();

    // 1. Check in-memory registry first
    const existing = this.rooms.get(cleanId);
    if (existing) {
      return existing;
    }

    // 2. Hydrate from database
    const dbRoom = await onlineChessService.getRoomById(cleanId, { includePasswordHash: true });
    if (!dbRoom) {
      return null; // Room does not exist; do not auto-create
    }

    // 3. Load active match data if available
    const dbMatch = await onlineChessService.getMatchByRoomId(cleanId);
    let fen = null;
    let pgn = null;
    let whiteTimeMs = null;
    let blackTimeMs = null;
    let activeColor = null;
    let matchId = null;
    let matchStartTime = null;

    if (dbMatch) {
      matchId = dbMatch.match_id;
      fen = dbMatch.current_fen;
      pgn = dbMatch.pgn;
      whiteTimeMs = dbMatch.white_time_ms;
      blackTimeMs = dbMatch.black_time_ms;
      activeColor = dbMatch.active_color;
      matchStartTime = dbMatch.started_at;
    }

    // If tournament room, inherit time controls from tournament if needed
    let initialSeconds = dbRoom.initial_time_seconds;
    let incrementSeconds = dbRoom.increment_seconds;

    if (dbRoom.room_type === 'TOURNAMENT' && dbRoom.game_id) {
      const tournGame = await onlineChessService.getOfficialTournamentGameDetails(dbRoom.game_id);
      if (tournGame && tournGame.tournament_id) {
        const [tRows] = await pool.query(
          'SELECT initial_time_seconds, increment_seconds FROM tournament WHERE tournament_id = ?',
          [tournGame.tournament_id]
        );
        if (tRows.length > 0 && tRows[0].initial_time_seconds) {
          initialSeconds = tRows[0].initial_time_seconds;
          incrementSeconds = tRows[0].increment_seconds;
        }
      }
    }

    const room = new ChessRoom(this.io, {
      roomId: dbRoom.room_id,
      roomType: dbRoom.room_type,
      gameId: dbRoom.game_id,
      createdBy: dbRoom.created_by,
      passwordHash: dbRoom.password_hash,
      whitePlayerId: dbRoom.white_player_id,
      blackPlayerId: dbRoom.black_player_id,
      status: dbRoom.status,
      createdAt: dbRoom.created_at,
      expiresAt: dbRoom.expires_at,
      initialTimeSeconds: initialSeconds,
      incrementSeconds: incrementSeconds,
      matchId,
      matchStartTime,
      fen,
      pgn,
      whiteTimeMs,
      blackTimeMs,
      activeColor,
    });

    this.rooms.set(cleanId, room);
    return room;
  }

  /**
   * Register a freshly provisioned room into the active registry
   */
  registerRoom(room) {
    if (!room || !room.roomId) return;
    this.rooms.set(room.roomId, room);
  }

  /**
   * Remove and dispose of a room
   */
  removeRoom(roomId) {
    if (!roomId) return;
    const room = this.rooms.get(roomId);
    if (room) {
      room.cleanup();
      this.rooms.delete(roomId);
    }
  }

  /**
   * Recovery on server startup:
   * Hydrates all active (WAITING, READY, IN_PROGRESS) rooms from the database into memory.
   */
  async recoverActiveRooms() {
    try {
      const [activeRows] = await pool.query(
        "SELECT room_id FROM online_room WHERE status IN ('WAITING', 'READY', 'IN_PROGRESS')"
      );

      console.log(`[ROOM_RECOVERY] Found ${activeRows.length} active room(s) to recover.`);

      for (const row of activeRows) {
        await this.getOrLoadRoom(row.room_id);
      }

      console.log(`[ROOM_RECOVERY] Successfully recovered ${this.rooms.size} room(s) in memory.`);
    } catch (err) {
      console.error('[ROOM_RECOVERY_ERROR] Failed to recover active rooms:', err.message);
    }
  }

  /**
   * Disposes of all rooms on server shutdown
   */
  dispose() {
    for (const [roomId, room] of this.rooms.entries()) {
      room.cleanup();
    }
    this.rooms.clear();
  }
}

export default RoomManager;

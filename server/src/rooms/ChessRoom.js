import { Chess } from 'chess.js';
import { pool } from '../config/db.js';
import { SOCKET_EVENTS } from '../sockets/events.js';
import onlineChessService from '../services/onlineChessService.js';

/**
 * Server-Authoritative Chess Room and Game Engine
 *
 * Implements FIDE-compliant chess engine mechanics using chess.js,
 * server-authoritative millisecond clocks, 60s tournament walkover timer,
 * concurrency serialization, atomic move persistence, and idempotent match completion.
 *
 * =========================================================================================
 * DRAW RULES DOCUMENTATION (FIDE vs ONLINE SPEED RULES):
 * =========================================================================================
 * - Stalemate: Automatic draw (FIDE Article 5.2.1).
 * - Insufficient Material: Automatic draw (FIDE Article 5.2.2 - K vs K, K+B vs K, K+N vs K, K+B vs K+B same color).
 * - Threefold Repetition: In formal over-the-board FIDE play (Article 9.2), threefold repetition
 *   must be claimed by a player on their turn; it becomes automatic only at fivefold repetition (9.6.1).
 *   In this engine, threefold repetition automatically declares a draw to match international
 *   online speed chess standards (Chess.com, Lichess, FIDE Online Arena).
 * - Fifty-Move Rule: In formal FIDE play (Article 9.3), a draw must be claimed after 50 plies without
 *   pawn move or capture; it becomes automatic only at 75 plies (9.6.2). In this engine,
 *   reaching 50 consecutive moves without capture or pawn advance automatically declares a draw.
 * - Draw Agreement: Either player may offer a draw via 'game:offer_draw'. The opponent may accept
 *   or decline via 'game:respond_draw'. Upon acceptance, the game immediately ends in a draw.
 * =========================================================================================
 */
export class ChessRoom {
  constructor(io, config) {
    this.io = io;
    this.roomId = config.roomId;
    this.roomType = config.roomType || 'CASUAL'; // 'CASUAL' | 'TOURNAMENT'
    this.gameId = config.gameId || null;
    this.createdBy = config.createdBy || null;
    this.passwordHash = config.passwordHash || null;

    this.timeControl = {
      initialSeconds: Number(config.initialTimeSeconds || config.initialSeconds || 600),
      incrementSeconds: Number(config.incrementSeconds || 0),
      name: `${Math.floor(Number(config.initialTimeSeconds || config.initialSeconds || 600) / 60)}+${Number(config.incrementSeconds || 0)}`,
    };

    this.status = config.status || 'WAITING'; // 'WAITING', 'READY', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'EXPIRED'
    this.createdAt = config.createdAt ? new Date(config.createdAt).getTime() : Date.now();
    this.expiresAt = config.expiresAt ? new Date(config.expiresAt).getTime() : null;

    // Expected assigned players for tournament rooms
    this.expectedWhitePlayerId = config.whitePlayerId ? Number(config.whitePlayerId) : null;
    this.expectedBlackPlayerId = config.blackPlayerId ? Number(config.blackPlayerId) : null;

    // Active player seats
    this.whitePlayer = null; // { userId, playerId, playerName, playerRating, socketId, isReady, connected }
    this.blackPlayer = null;
    this.overseers = new Map(); // socketId -> { userId, role }

    this.chess = new Chess();
    this.matchId = config.matchId ? Number(config.matchId) : null;
    this.matchStartTime = config.matchStartTime ? new Date(config.matchStartTime).getTime() : null;
    this.history = [];
    this.lastMove = null;
    this.capturedWhite = [];
    this.capturedBlack = [];
    this.drawOfferedBy = null;
    this.result = null;

    this.clocks = {
      whiteRemainingMs: this.timeControl.initialSeconds * 1000,
      blackRemainingMs: this.timeControl.initialSeconds * 1000,
      activeColor: 'w',
      lastTickTimestamp: Date.now(),
    };

    // Concurrency and timers
    this.clockInterval = null;
    this.walkoverTimer = null;
    this.isCompleting = false;
    this.actionQueue = Promise.resolve(); // Per-room action serialization queue
    this.lastRequestId = null;
    this.lastProcessedResponse = null;

    // Restore existing moves or PGN if rehydrating from database
    if (config.fen) {
      try {
        this.chess.load(config.fen);
      } catch (e) {
        console.warn(`[CHESS_REHYDRATE_WARN] Failed to load FEN for room ${this.roomId}:`, e.message);
      }
    } else if (config.pgn) {
      try {
        this.chess.loadPgn(config.pgn);
      } catch (e) {
        console.warn(`[CHESS_REHYDRATE_WARN] Failed to load PGN for room ${this.roomId}:`, e.message);
      }
    }
    if (config.whiteTimeMs != null) this.clocks.whiteRemainingMs = Math.max(0, Number(config.whiteTimeMs));
    if (config.blackTimeMs != null) this.clocks.blackRemainingMs = Math.max(0, Number(config.blackTimeMs));
    if (config.activeColor) this.clocks.activeColor = config.activeColor === 'BLACK' || config.activeColor === 'b' ? 'b' : 'w';

    // If room is tournament and currently waiting with deadline, resume walkover timer
    if (this.roomType === 'TOURNAMENT' && this.status === 'WAITING' && this.expiresAt) {
      const remainingMs = this.expiresAt - Date.now();
      if (remainingMs > 0) {
        this.walkoverTimer = setTimeout(() => this.handleWalkoverTimeout(), remainingMs);
      } else {
        // Expired while offline
        setTimeout(() => this.handleWalkoverTimeout(), 100);
      }
    }
  }

  /**
   * Get public, sanitized snapshot of room state
   */
  getRoomState() {
    return {
      roomId: this.roomId,
      roomType: this.roomType,
      gameId: this.gameId,
      status: this.status,
      timeControl: this.timeControl,
      createdAt: this.createdAt,
      waitingDeadline: this.expiresAt,
      whitePlayer: this.whitePlayer
        ? {
            userId: this.whitePlayer.userId,
            playerId: this.whitePlayer.playerId,
            name: this.whitePlayer.playerName,
            rating: this.whitePlayer.playerRating,
            color: 'w',
            isReady: this.whitePlayer.isReady,
            connected: this.whitePlayer.connected,
          }
        : null,
      blackPlayer: this.blackPlayer
        ? {
            userId: this.blackPlayer.userId,
            playerId: this.blackPlayer.playerId,
            name: this.blackPlayer.playerName,
            rating: this.blackPlayer.playerRating,
            color: 'b',
            isReady: this.blackPlayer.isReady,
            connected: this.blackPlayer.connected,
          }
        : null,
      fen: this.chess.fen(),
      turn: this.chess.turn(),
      inCheck: this.chess.inCheck(),
      history: this.history,
      lastMove: this.lastMove,
      capturedWhite: [...this.capturedWhite],
      capturedBlack: [...this.capturedBlack],
      clocks: {
        whiteRemainingMs: this.clocks.whiteRemainingMs,
        blackRemainingMs: this.clocks.blackRemainingMs,
        activeColor: this.clocks.activeColor,
      },
      drawOfferedBy: this.drawOfferedBy,
      result: this.result ? { ...this.result } : null,
      pgn: this.chess.pgn(),
    };
  }

  /**
   * Broadcast sanitized room state to room participants
   */
  broadcastRoomState() {
    const state = this.getRoomState();
    this.io.to(this.roomId).emit(SOCKET_EVENTS.SERVER.ROOM_UPDATED, { roomState: state });
  }

  /**
   * Player seat assignment and join handler
   */
  async handleJoin(socket, user, password = null) {
    if (this.status === 'COMPLETED' || this.status === 'CANCELLED' || this.status === 'EXPIRED') {
      return { success: false, error: 'MATCH_CONCLUDED: Room is no longer active.' };
    }

    const playerId = user.playerId;
    const userId = user.userId;

    // 1. Tournament Seat and Pairing Enforcement
    if (this.roomType === 'TOURNAMENT') {
      const isWhite = playerId && Number(playerId) === this.expectedWhitePlayerId;
      const isBlack = playerId && Number(playerId) === this.expectedBlackPlayerId;

      if (!isWhite && !isBlack) {
        // Check if user is an authorized overseer (Admin or Tournament Organizer)
        if (user.isAdmin || user.isOrganizer) {
          this.overseers.set(socket.id, { userId, role: user.role });
          await socket.join(this.roomId);
          return {
            success: true,
            isOverseer: true,
            color: null,
            roomState: this.getRoomState(),
          };
        }
        return { success: false, error: 'UNAUTHORIZED_TOURNAMENT_PARTICIPANT: You are not an assigned player for this official fixture.' };
      }

      // Enforce assigned color
      const assignedColor = isWhite ? 'w' : 'b';

      // Check reconnection / multi-tab policy for White
      if (assignedColor === 'w') {
        if (this.whitePlayer && this.whitePlayer.userId === userId) {
          // Reconnecting existing player: supersede previous socket
          if (this.whitePlayer.socketId && this.whitePlayer.socketId !== socket.id) {
            this.io.to(this.whitePlayer.socketId).emit(SOCKET_EVENTS.SERVER.GAME_ERROR, {
              code: 'SESSION_SUPERSEDED',
              message: 'Your seat was re-opened from another tab or device.',
            });
          }
          this.whitePlayer.socketId = socket.id;
          this.whitePlayer.connected = true;
          await socket.join(this.roomId);
          this.broadcastRoomState();
          return { success: true, color: 'w', roomState: this.getRoomState() };
        }

        // New White Player seat occupancy
        this.whitePlayer = {
          userId,
          playerId,
          playerName: user.playerName,
          playerRating: user.playerRating,
          socketId: socket.id,
          isReady: false,
          connected: true,
        };
      }

      // Check reconnection / multi-tab policy for Black
      if (assignedColor === 'b') {
        if (this.blackPlayer && this.blackPlayer.userId === userId) {
          if (this.blackPlayer.socketId && this.blackPlayer.socketId !== socket.id) {
            this.io.to(this.blackPlayer.socketId).emit(SOCKET_EVENTS.SERVER.GAME_ERROR, {
              code: 'SESSION_SUPERSEDED',
              message: 'Your seat was re-opened from another tab or device.',
            });
          }
          this.blackPlayer.socketId = socket.id;
          this.blackPlayer.connected = true;
          await socket.join(this.roomId);
          this.broadcastRoomState();
          return { success: true, color: 'b', roomState: this.getRoomState() };
        }

        this.blackPlayer = {
          userId,
          playerId,
          playerName: user.playerName,
          playerRating: user.playerRating,
          socketId: socket.id,
          isReady: false,
          connected: true,
        };
      }

      await socket.join(this.roomId);

      // Walkover Countdown Logic for Tournament Rooms:
      // If exactly ONE player has joined, initiate 60s absence countdown
      if ((this.whitePlayer && !this.blackPlayer) || (!this.whitePlayer && this.blackPlayer)) {
        if (!this.walkoverTimer) {
          await this.startWalkoverCountdown();
        }
      } else if (this.whitePlayer && this.blackPlayer) {
        // Both players are present: cancel walkover countdown and transition to READY
        await this.cancelWalkoverCountdown();
        this.status = 'READY';
        await pool.query('UPDATE online_room SET status = ? WHERE room_id = ?', ['READY', this.roomId]);
      }

      this.broadcastRoomState();
      return { success: true, color: assignedColor, roomState: this.getRoomState() };
    }

    // 2. Casual Room Join Logic
    if (this.roomType === 'CASUAL') {
      // Reconnection check
      if (this.whitePlayer && (this.whitePlayer.userId === userId || this.whitePlayer.playerId === playerId)) {
        this.whitePlayer.socketId = socket.id;
        this.whitePlayer.connected = true;
        await socket.join(this.roomId);
        this.broadcastRoomState();
        return { success: true, color: 'w', roomState: this.getRoomState() };
      }
      if (this.blackPlayer && (this.blackPlayer.userId === userId || this.blackPlayer.playerId === playerId)) {
        this.blackPlayer.socketId = socket.id;
        this.blackPlayer.connected = true;
        await socket.join(this.roomId);
        this.broadcastRoomState();
        return { success: true, color: 'b', roomState: this.getRoomState() };
      }

      // Check pre-assigned seats from database hydration
      const isAssignedWhite = (this.expectedWhitePlayerId && this.expectedWhitePlayerId === playerId) ||
        (this.createdBy && Number(this.createdBy) === userId);
      const isAssignedBlack = this.expectedBlackPlayerId && this.expectedBlackPlayerId === playerId;

      if (isAssignedWhite) {
        this.whitePlayer = {
          userId,
          playerId,
          playerName: user.playerName,
          playerRating: user.playerRating,
          socketId: socket.id,
          isReady: false,
          connected: true,
        };
        this.expectedWhitePlayerId = playerId;
        await socket.join(this.roomId);
        if (this.blackPlayer || this.expectedBlackPlayerId) {
          this.status = 'READY';
        }
        this.broadcastRoomState();
        return { success: true, color: 'w', roomState: this.getRoomState() };
      }

      if (isAssignedBlack) {
        this.blackPlayer = {
          userId,
          playerId,
          playerName: user.playerName,
          playerRating: user.playerRating,
          socketId: socket.id,
          isReady: false,
          connected: true,
        };
        this.expectedBlackPlayerId = playerId;
        await socket.join(this.roomId);
        this.status = 'READY';
        this.broadcastRoomState();
        return { success: true, color: 'b', roomState: this.getRoomState() };
      }

      // Dynamically assigning seats if not yet assigned in database:
      if (!this.whitePlayer && !this.expectedWhitePlayerId) {
        this.whitePlayer = {
          userId,
          playerId,
          playerName: user.playerName,
          playerRating: user.playerRating,
          socketId: socket.id,
          isReady: false,
          connected: true,
        };
        this.expectedWhitePlayerId = playerId;
        await socket.join(this.roomId);
        await pool.query('UPDATE online_room SET white_player_id = ? WHERE room_id = ?', [playerId, this.roomId]);
        this.broadcastRoomState();
        return { success: true, color: 'w', roomState: this.getRoomState() };
      } else if (!this.blackPlayer && !this.expectedBlackPlayerId) {
        // Self-play prevention
        if ((this.whitePlayer && this.whitePlayer.playerId === playerId) || (this.createdBy && Number(this.createdBy) === userId)) {
          return { success: false, error: 'SELF_PLAY_FORBIDDEN: You cannot play against yourself.' };
        }
        this.blackPlayer = {
          userId,
          playerId,
          playerName: user.playerName,
          playerRating: user.playerRating,
          socketId: socket.id,
          isReady: false,
          connected: true,
        };
        this.expectedBlackPlayerId = playerId;
        await socket.join(this.roomId);
        this.status = 'READY';
        await pool.query(
          'UPDATE online_room SET black_player_id = ?, status = ? WHERE room_id = ?',
          [playerId, 'READY', this.roomId]
        );
        this.broadcastRoomState();
        return { success: true, color: 'b', roomState: this.getRoomState() };
      } else {
        return { success: false, error: 'ROOM_FULL: Exactly two players allowed in private match.' };
      }
    }

    return { success: false, error: 'UNKNOWN_ROOM_TYPE' };
  }

  /**
   * Handle user disconnection
   */
  handleDisconnect(socketId) {
    if (this.whitePlayer && this.whitePlayer.socketId === socketId) {
      this.whitePlayer.connected = false;
      this.io.to(this.roomId).emit(SOCKET_EVENTS.SERVER.ROOM_UPDATED, {
        roomState: this.getRoomState(),
      });
    } else if (this.blackPlayer && this.blackPlayer.socketId === socketId) {
      this.blackPlayer.connected = false;
      this.io.to(this.roomId).emit(SOCKET_EVENTS.SERVER.ROOM_UPDATED, {
        roomState: this.getRoomState(),
      });
    } else if (this.overseers.has(socketId)) {
      this.overseers.delete(socketId);
    }
  }

  /**
   * 60-Second Walkover Countdown (Server-Authoritative)
   */
  async startWalkoverCountdown() {
    if (this.roomType !== 'TOURNAMENT' || this.walkoverTimer) return;

    const deadline = Date.now() + 60000;
    this.expiresAt = deadline;

    // Persist deadline to online_room to withstand server restarts
    await pool.query('UPDATE online_room SET expires_at = ? WHERE room_id = ?', [
      new Date(deadline),
      this.roomId,
    ]);

    this.walkoverTimer = setTimeout(() => {
      this.handleWalkoverTimeout();
    }, 60000);
  }

  async cancelWalkoverCountdown() {
    if (this.walkoverTimer) {
      clearTimeout(this.walkoverTimer);
      this.walkoverTimer = null;
    }
    this.expiresAt = null;
    await pool.query('UPDATE online_room SET expires_at = NULL WHERE room_id = ?', [this.roomId]);
  }

  async handleWalkoverTimeout() {
    if (this.status !== 'WAITING' || this.roomType !== 'TOURNAMENT') return;

    if (this.walkoverTimer) {
      clearTimeout(this.walkoverTimer);
      this.walkoverTimer = null;
    }

    // Award walkover only if exactly one player was present
    if (this.whitePlayer && !this.blackPlayer) {
      await this.completeMatch(
        'WALKOVER',
        'WHITE',
        this.whitePlayer.playerId,
        'Opponent failed to join within the allowed 60 seconds.'
      );
    } else if (!this.whitePlayer && this.blackPlayer) {
      await this.completeMatch(
        'WALKOVER',
        'BLACK',
        this.blackPlayer.playerId,
        'Opponent failed to join within the allowed 60 seconds.'
      );
    } else {
      // Neither player present
      this.status = 'EXPIRED';
      await pool.query("UPDATE online_room SET status = 'EXPIRED' WHERE room_id = ?", [this.roomId]);
      this.broadcastRoomState();
    }
  }

  /**
   * Ready confirmation handler
   */
  async handleReady(userId) {
    if (this.status !== 'READY' && this.status !== 'WAITING') {
      return { success: false, started: false, error: 'Match is already in progress or completed.' };
    }

    if (this.whitePlayer && this.whitePlayer.userId === userId) {
      this.whitePlayer.isReady = true;
    } else if (this.blackPlayer && this.blackPlayer.userId === userId) {
      this.blackPlayer.isReady = true;
    } else {
      return { success: false, started: false, error: 'User is not a player in this match.' };
    }

    this.broadcastRoomState();

    // Check if both players are ready
    if (this.whitePlayer?.isReady && this.blackPlayer?.isReady) {
      await this.startMatch();
      return { success: true, started: true };
    }

    return { success: true, started: false };
  }

  /**
   * Start match and authoritative clocks
   */
  async startMatch() {
    if (this.status === 'IN_PROGRESS' || this.status === 'COMPLETED') return;

    this.status = 'IN_PROGRESS';
    this.matchStartTime = Date.now();
    this.chess.reset();
    this.history = [];
    this.lastMove = null;
    this.capturedWhite = [];
    this.capturedBlack = [];
    this.drawOfferedBy = null;

    this.clocks = {
      whiteRemainingMs: this.timeControl.initialSeconds * 1000,
      blackRemainingMs: this.timeControl.initialSeconds * 1000,
      activeColor: 'w',
      lastTickTimestamp: Date.now(),
    };

    // Ensure online_match record exists
    if (!this.matchId) {
      const [ins] = await pool.query(
        `INSERT INTO online_match (
          room_id, white_player_id, black_player_id, status, current_fen, pgn,
          white_time_ms, black_time_ms, active_color, clock_updated_at, started_at
        ) VALUES (?, ?, ?, 'IN_PROGRESS', ?, '', ?, ?, 'WHITE', NOW(3), NOW(3))
        ON DUPLICATE KEY UPDATE status = 'IN_PROGRESS'`,
        [
          this.roomId,
          this.whitePlayer.playerId,
          this.blackPlayer.playerId,
          this.chess.fen(),
          this.clocks.whiteRemainingMs,
          this.clocks.blackRemainingMs,
        ]
      );
      this.matchId = ins.insertId;
    } else {
      await pool.query(
        "UPDATE online_match SET status = 'IN_PROGRESS', started_at = NOW(3) WHERE match_id = ?",
        [this.matchId]
      );
    }

    await pool.query("UPDATE online_room SET status = 'IN_PROGRESS' WHERE room_id = ?", [this.roomId]);

    this.startClockTicker();
    this.broadcastRoomState();

    this.io.to(this.roomId).emit(SOCKET_EVENTS.SERVER.MATCH_STARTED, {
      fen: this.chess.fen(),
      clocks: { ...this.clocks },
      timeControl: this.timeControl,
    });
  }

  /**
   * Server-Authoritative Clock Ticker
   */
  startClockTicker() {
    if (this.clockInterval) {
      clearInterval(this.clockInterval);
    }

    this.clockInterval = setInterval(() => {
      if (this.status !== 'IN_PROGRESS' || !this.clocks.activeColor) {
        if (this.clockInterval) clearInterval(this.clockInterval);
        return;
      }

      const now = Date.now();
      const elapsed = Math.max(0, now - this.clocks.lastTickTimestamp);
      this.clocks.lastTickTimestamp = now;

      if (this.clocks.activeColor === 'w') {
        this.clocks.whiteRemainingMs = Math.max(0, this.clocks.whiteRemainingMs - elapsed);
        if (this.clocks.whiteRemainingMs === 0) {
          this.handleTimeout('w');
        }
      } else {
        this.clocks.blackRemainingMs = Math.max(0, this.clocks.blackRemainingMs - elapsed);
        if (this.clocks.blackRemainingMs === 0) {
          this.handleTimeout('b');
        }
      }
    }, 100);
  }

  /**
   * Handle Clock Timeout
   */
  async handleTimeout(flaggedColor) {
    if (this.status !== 'IN_PROGRESS') return;

    const winnerColor = flaggedColor === 'w' ? 'BLACK' : 'WHITE';
    const winnerPlayer = winnerColor === 'WHITE' ? this.whitePlayer : this.blackPlayer;

    await this.completeMatch(
      'TIMEOUT',
      winnerColor,
      winnerPlayer?.playerId || null,
      `${flaggedColor === 'w' ? 'White' : 'Black'} ran out of time.`
    );
  }

  /**
   * Handle Move Submission (Serialized per room)
   */
  async handleMove(params) {
    return new Promise((resolve) => {
      this.actionQueue = this.actionQueue
        .then(async () => {
          const res = await this._executeMoveInternal(params);
          resolve(res);
        })
        .catch((err) => {
          console.error('[MOVE_EXECUTION_ERROR]:', err);
          resolve({ success: false, error: 'INTERNAL_MOVE_ERROR' });
        });
    });
  }

  async _executeMoveInternal(params) {
    const { playerId, matchId, expectedPly, requestId, move } = params;

    if (this.status !== 'IN_PROGRESS') {
      return { success: false, error: 'MATCH_NOT_IN_PROGRESS: Cannot move when match is not active.' };
    }

    // 1. Request Idempotency Check
    if (requestId && this.lastRequestId === requestId && this.lastProcessedResponse) {
      return this.lastProcessedResponse;
    }

    // 2. Expected Ply Enforcement (Stale Move Prevention)
    const currentPly = this.history.length + 1;
    if (expectedPly != null && Number(expectedPly) !== currentPly) {
      return {
        success: false,
        error: `STALE_MOVE_REJECTED: Expected ply ${currentPly}, received ${expectedPly}. Board out of sync.`,
      };
    }

    // 3. Turn & Color Verification
    const activeColor = this.chess.turn(); // 'w' | 'b'
    const activePlayer = activeColor === 'w' ? this.whitePlayer : this.blackPlayer;

    if (!activePlayer || Number(activePlayer.playerId) !== Number(playerId)) {
      return { success: false, error: 'TURN_VIOLATION: It is not your turn to move.' };
    }

    // 4. Time Deduction
    const now = Date.now();
    const elapsed = Math.max(0, now - this.clocks.lastTickTimestamp);
    if (activeColor === 'w') {
      this.clocks.whiteRemainingMs = Math.max(0, this.clocks.whiteRemainingMs - elapsed);
    } else {
      this.clocks.blackRemainingMs = Math.max(0, this.clocks.blackRemainingMs - elapsed);
    }

    // 5. Engine Ply Validation (chess.js)
    let moveResult = null;
    try {
      moveResult = this.chess.move({
        from: move.from,
        to: move.to,
        promotion: move.promotion || 'q',
      });
    } catch {
      return { success: false, error: 'ILLEGAL_MOVE: Move coordinates or promotion are illegal.' };
    }

    if (!moveResult) {
      return { success: false, error: 'ILLEGAL_MOVE: Ply rejected by chess engine.' };
    }

    // 6. Increment added ONLY upon valid move
    if (activeColor === 'w') {
      this.clocks.whiteRemainingMs += this.timeControl.incrementSeconds * 1000;
    } else {
      this.clocks.blackRemainingMs += this.timeControl.incrementSeconds * 1000;
    }

    const nextTurn = this.chess.turn();
    this.clocks.activeColor = nextTurn;
    this.clocks.lastTickTimestamp = now;

    // Track captures
    if (moveResult.captured) {
      if (activeColor === 'w') {
        this.capturedWhite.push(moveResult.captured);
      } else {
        this.capturedBlack.push(moveResult.captured);
      }
    }

    const moveRecord = {
      from: moveResult.from,
      to: moveResult.to,
      piece: moveResult.piece,
      color: activeColor,
      san: moveResult.san,
      captured: moveResult.captured || null,
      promotion: moveResult.promotion || null,
      timeSpentMs: elapsed,
      fenAfter: this.chess.fen(),
      timestamp: now,
    };

    // 7. Atomic Database Persistence
    const persistResult = await onlineChessService.persistMoveTransaction({
      matchId: this.matchId,
      playerId,
      plyNo: currentPly,
      fromSquare: moveResult.from,
      toSquare: moveResult.to,
      san: moveResult.san,
      promotion: moveResult.promotion || null,
      fenAfter: this.chess.fen(),
      timeRemainingMs: activeColor === 'w' ? this.clocks.whiteRemainingMs : this.clocks.blackRemainingMs,
      whiteTimeMs: this.clocks.whiteRemainingMs,
      blackTimeMs: this.clocks.blackRemainingMs,
      activeColor: nextTurn === 'w' ? 'WHITE' : 'BLACK',
      pgn: this.chess.pgn(),
      clockUpdatedAt: new Date(now),
    });

    if (!persistResult.success) {
      // Rollback in-memory engine state
      this.chess.undo();
      if (moveResult.captured) {
        if (activeColor === 'w') this.capturedWhite.pop();
        else this.capturedBlack.pop();
      }
      this.clocks.activeColor = activeColor;
      return { success: false, error: `PERSISTENCE_FAILED: ${persistResult.error}` };
    }

    this.history.push(moveRecord);
    this.lastMove = { from: moveResult.from, to: moveResult.to, san: moveResult.san };
    this.lastRequestId = requestId;

    // 8. Game Over Evaluations
    if (this.chess.isGameOver()) {
      if (this.chess.isCheckmate()) {
        const winnerColor = activeColor === 'w' ? 'WHITE' : 'BLACK';
        const winner = activeColor === 'w' ? this.whitePlayer : this.blackPlayer;
        await this.completeMatch(
          'CHECKMATE',
          winnerColor,
          winner?.playerId || null,
          `Checkmate! ${winnerColor} wins.`
        );
      } else if (this.chess.isStalemate()) {
        await this.completeMatch('STALEMATE', 'DRAW', null, 'Game drawn by stalemate.');
      } else if (this.chess.isThreefoldRepetition()) {
        await this.completeMatch('THREEFOLD_REPETITION', 'DRAW', null, 'Game drawn by threefold repetition.');
      } else if (this.chess.isInsufficientMaterial()) {
        await this.completeMatch('INSUFFICIENT_MATERIAL', 'DRAW', null, 'Game drawn due to insufficient material.');
      } else {
        await this.completeMatch('FIFTY_MOVE_RULE', 'DRAW', null, 'Game drawn by 50-move rule.');
      }
    } else {
      // Broadcast legal move made
      this.io.to(this.roomId).emit(SOCKET_EVENTS.SERVER.GAME_MOVE_MADE, {
        move: moveRecord,
        fen: this.chess.fen(),
        turn: nextTurn,
        clocks: { ...this.clocks },
        capturedWhite: this.capturedWhite,
        capturedBlack: this.capturedBlack,
      });
    }

    const successResponse = {
      success: true,
      move: moveRecord,
      fen: this.chess.fen(),
      turn: nextTurn,
      clocks: { ...this.clocks },
    };

    this.lastProcessedResponse = successResponse;
    return successResponse;
  }

  /**
   * Resignation handler
   */
  async handleResign(userId) {
    if (this.status !== 'IN_PROGRESS') {
      return { success: false, error: 'MATCH_NOT_IN_PROGRESS' };
    }

    const isWhite = this.whitePlayer && this.whitePlayer.userId === userId;
    const isBlack = this.blackPlayer && this.blackPlayer.userId === userId;

    if (!isWhite && !isBlack) {
      return { success: false, error: 'NOT_A_PLAYER' };
    }

    const resigningColor = isWhite ? 'WHITE' : 'BLACK';
    const winnerColor = isWhite ? 'BLACK' : 'WHITE';
    const winnerPlayer = isWhite ? this.blackPlayer : this.whitePlayer;

    await this.completeMatch(
      'RESIGNATION',
      winnerColor,
      winnerPlayer?.playerId || null,
      `${resigningColor} has resigned.`
    );

    return { success: true };
  }

  /**
   * Draw Offer handler
   */
  handleOfferDraw(userId) {
    if (this.status !== 'IN_PROGRESS') return { success: false, error: 'MATCH_NOT_IN_PROGRESS' };

    const isWhite = this.whitePlayer && this.whitePlayer.userId === userId;
    const isBlack = this.blackPlayer && this.blackPlayer.userId === userId;
    if (!isWhite && !isBlack) return { success: false, error: 'NOT_A_PLAYER' };

    const playerId = isWhite ? this.whitePlayer.playerId : this.blackPlayer.playerId;
    this.drawOfferedBy = playerId;

    this.io.to(this.roomId).emit(SOCKET_EVENTS.SERVER.GAME_DRAW_OFFERED, {
      offeredByPlayerId: playerId,
    });
    this.broadcastRoomState();

    return { success: true };
  }

  /**
   * Draw Response handler
   */
  async handleRespondDraw(userId, accept) {
    if (this.status !== 'IN_PROGRESS' || !this.drawOfferedBy) {
      return { success: false, error: 'NO_ACTIVE_DRAW_OFFER' };
    }

    const isWhite = this.whitePlayer && this.whitePlayer.userId === userId;
    const isBlack = this.blackPlayer && this.blackPlayer.userId === userId;
    if (!isWhite && !isBlack) return { success: false, error: 'NOT_A_PLAYER' };

    const respondentPlayerId = isWhite ? this.whitePlayer.playerId : this.blackPlayer.playerId;
    if (respondentPlayerId === this.drawOfferedBy) {
      return { success: false, error: 'CANNOT_ACCEPT_OWN_DRAW_OFFER' };
    }

    this.drawOfferedBy = null;

    if (accept) {
      await this.completeMatch('DRAW_AGREEMENT', 'DRAW', null, 'Game drawn by mutual agreement.');
    } else {
      this.broadcastRoomState();
    }

    return { success: true };
  }

  /**
   * Single Authoritative Match Completion Pathway
   */
  async completeMatch(endReason, outcome, winnerPlayerId, message) {
    if (this.isCompleting || this.status === 'COMPLETED') return;
    this.isCompleting = true;
    this.status = 'COMPLETED';

    // Clear all interval clocks and walkover timers immediately
    if (this.clockInterval) {
      clearInterval(this.clockInterval);
      this.clockInterval = null;
    }
    if (this.walkoverTimer) {
      clearTimeout(this.walkoverTimer);
      this.walkoverTimer = null;
    }

    const completedAt = Date.now();
    this.result = {
      winner: outcome === 'WHITE' ? 'white' : outcome === 'BLACK' ? 'black' : 'draw',
      winnerPlayerId,
      reason: endReason,
      message,
      completedAt,
    };

    // Update or insert online_match table (result_synced = FALSE ensures official sync occurs in Phase 6)
    if (this.matchId) {
      await pool.query(
        `UPDATE online_match
         SET status = 'COMPLETED',
             outcome = ?,
             end_reason = ?,
             current_fen = ?,
             pgn = ?,
             white_time_ms = ?,
             black_time_ms = ?,
             result_synced = FALSE,
             ended_at = NOW(3)
         WHERE match_id = ?`,
        [
          outcome,
          endReason,
          this.chess.fen(),
          this.chess.pgn(),
          this.clocks.whiteRemainingMs,
          this.clocks.blackRemainingMs,
          this.matchId,
        ]
      );
    } else {
      // If match was completed before startMatch was called (e.g. pre-match WALKOVER),
      // insert the completed match record so it is properly recorded in online_match.
      const whitePid = this.whitePlayer?.playerId || this.expectedWhitePlayerId;
      const blackPid = this.blackPlayer?.playerId || this.expectedBlackPlayerId;
      if (whitePid && blackPid) {
        const [ins] = await pool.query(
          `INSERT INTO online_match (
            room_id, white_player_id, black_player_id, status, outcome, end_reason,
            current_fen, pgn, white_time_ms, black_time_ms, active_color,
            result_synced, started_at, ended_at
          ) VALUES (?, ?, ?, 'COMPLETED', ?, ?, ?, ?, ?, ?, 'WHITE', FALSE, NOW(3), NOW(3))`,
          [
            this.roomId,
            whitePid,
            blackPid,
            outcome,
            endReason,
            this.chess.fen(),
            this.chess.pgn() || '',
            this.clocks.whiteRemainingMs,
            this.clocks.blackRemainingMs,
          ]
        );
        this.matchId = ins.insertId;
      }
    }

    await pool.query("UPDATE online_room SET status = 'COMPLETED' WHERE room_id = ?", [this.roomId]);

    // Official Tournament Automatic Result Synchronization (Phase 6)
    if (this.roomType === 'TOURNAMENT' && this.gameId && this.matchId) {
      try {
        const syncRes = await onlineChessService.syncTournamentResult(this.matchId, { dryRun: false });
        if (syncRes.success && syncRes.synced) {
          const [ratingRows] = await pool.query(
            `SELECT rh.player_id, p.name, rh.old_rating, rh.new_rating, rh.rating_change
             FROM rating_history rh
             JOIN player p ON p.player_id = rh.player_id
             WHERE rh.game_id = ?
             ORDER BY rh.history_id ASC`,
            [this.gameId]
          );
          if (ratingRows.length > 0) {
            this.result.ratingChanges = ratingRows;
          }
        }
      } catch (syncErr) {
        console.error(`[SYNC_TOURNAMENT_ERROR] Failed to automatically sync tournament result for match ${this.matchId}:`, syncErr.message);
      }
    }

    this.broadcastRoomState();

    this.io.to(this.roomId).emit(SOCKET_EVENTS.SERVER.MATCH_OVER, {
      result: this.result,
      outcome,
      endReason,
      message,
    });
  }

  /**
   * Clean disposal of timers
   */
  cleanup() {
    if (this.clockInterval) {
      clearInterval(this.clockInterval);
      this.clockInterval = null;
    }
    if (this.walkoverTimer) {
      clearTimeout(this.walkoverTimer);
      this.walkoverTimer = null;
    }
  }
}

export default ChessRoom;

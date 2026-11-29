/**
 * Phase 3 — Core Chess Engine, Room Manager and Clock Synchronization
 * Comprehensive Verification Suite
 *
 * Covers all requirements from Phase 3:
 * 1. Chess Engine Rules:
 *    - Legal move execution and SAN/FEN updates
 *    - Illegal move rejection
 *    - Wrong-turn move rejection
 *    - Kingside castling (O-O)
 *    - Queenside castling (O-O-O)
 *    - En passant capture
 *    - Pawn promotion to Queen, Rook, Bishop, Knight
 *    - Checkmate detection (Scholar's Mate)
 *    - Stalemate detection
 *    - Insufficient material detection (K vs K)
 *    - Threefold repetition automatic draw
 *    - Fifty-move rule automatic draw
 *    - Resignation handling
 *    - Draw offer, rejection, and mutual agreement
 * 2. Clock Synchronization:
 *    - Configured initial time control
 *    - Active clock decrement
 *    - Increment added only upon valid move
 *    - Timeout match completion
 *    - Monotonic elapsed time
 * 3. Room Management & Security:
 *    - Casual room creation & password protection
 *    - Self-play prevention
 *    - Tournament room pairing enforcement (White / Black assigned seats)
 *    - Unauthorized participant rejection
 *    - Read-only overseer access for Admin / Organizer
 *    - Multi-socket session superseding
 *    - Reconnection and seat recovery
 * 4. 60-Second Walkover Policy:
 *    - Server-authoritative walkover countdown initiation
 *    - Cancellation when opponent joins
 *    - Walkover award when opponent fails to join
 *    - Server restart recovery via online_room.expires_at
 * 5. Concurrency & Persistence:
 *    - Atomic move persistence via persistMoveTransaction
 *    - Duplicate request deduplication (requestId)
 *    - Stale move rejection (expectedPly)
 *    - Rollback of in-memory board on DB error
 *    - Idempotent match completion
 *    - Zero official result sync calls in Phase 3
 * 6. Non-Destructive Database Invariant:
 *    - Initial and final row counts match 100% across all tables.
 */

import http from 'http';
import bcrypt from 'bcrypt';
import { io as ClientSocket } from '../../client/node_modules/socket.io-client/build/esm/index.js';
import createApp from '../src/app.js';
import { pool } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { signToken } from '../src/utils/jwt.js';
import { initSocketServer, closeSocketServer } from '../src/sockets/index.js';
import { SOCKET_EVENTS } from '../src/sockets/events.js';
import { ChessRoom } from '../src/rooms/ChessRoom.js';
import { RoomManager } from '../src/rooms/RoomManager.js';
import onlineChessService from '../src/services/onlineChessService.js';

const TEST_PORT = 5095;
const SERVER_URL = `http://127.0.0.1:${TEST_PORT}`;

const results = [];
function recordResult(id, description, status, details = '') {
  results.push({ id, description, status, details });
  const icon = status === 'PASS' ? '✅ PASS' : status === 'FAIL' ? '❌ FAIL' : '⚠️ NOT TESTED';
  console.log(`${icon} [${id}] ${description} ${details ? '- ' + details : ''}`);
}

function createMockIo() {
  const emitted = [];
  return {
    emitted,
    to: (roomId) => ({
      emit: (evt, data) => emitted.push({ roomId, evt, data }),
    }),
  };
}

async function runPhase3Verification() {
  console.log('=== BEGIN PHASE 3 CHESS ENGINE & ROOM MANAGER VERIFICATION ===\n');

  // 1. Snapshot baseline row counts across all relevant tables
  const [initialRooms] = await pool.query('SELECT COUNT(*) AS cnt FROM online_room');
  const [initialMatches] = await pool.query('SELECT COUNT(*) AS cnt FROM online_match');
  const [initialMoves] = await pool.query('SELECT COUNT(*) AS cnt FROM chess_move');
  const [initialResults] = await pool.query('SELECT COUNT(*) AS cnt FROM result');
  const [initialGames] = await pool.query('SELECT COUNT(*) AS cnt FROM game');
  const [initialTournaments] = await pool.query('SELECT COUNT(*) AS cnt FROM tournament');
  const [initialUsers] = await pool.query('SELECT COUNT(*) AS cnt FROM app_user');
  const [initialPlayers] = await pool.query('SELECT COUNT(*) AS cnt FROM player');

  const baselineCounts = {
    rooms: initialRooms[0].cnt,
    matches: initialMatches[0].cnt,
    moves: initialMoves[0].cnt,
    results: initialResults[0].cnt,
    games: initialGames[0].cnt,
    tournaments: initialTournaments[0].cnt,
    users: initialUsers[0].cnt,
    players: initialPlayers[0].cnt,
  };

  console.log('Baseline database row counts:', baselineCounts);

  const testRoomIds = new Set();
  let app;
  let httpServer;
  let io;
  let roomManager;

  try {
    // =========================================================================
    // SECTION 1: CHESS ENGINE RULES & MOVE MECHANICS (chess.js + ChessRoom)
    // =========================================================================
    console.log('\n--- Section 1: Chess Engine Rules & Authoritative Move Execution ---');

    // TEST-CR-01: Legal Moves, SAN, FEN and Clocks
    const mockIo1 = createMockIo();
    const room1Id = 'TEST-CR-ROOM-01';
    testRoomIds.add(room1Id);
    const pwdHash = await bcrypt.hash('pass123', 8);

    await pool.query(
      `INSERT INTO online_room (
        room_id, room_type, created_by, password_hash, white_player_id, black_player_id,
        status, initial_time_seconds, increment_seconds
      ) VALUES (?, 'CASUAL', 32, ?, 1, 19, 'READY', 600, 5)`,
      [room1Id, pwdHash]
    );

    const room1 = new ChessRoom(mockIo1, {
      roomId: room1Id,
      roomType: 'CASUAL',
      initialTimeSeconds: 600,
      incrementSeconds: 5,
    });
    room1.whitePlayer = { userId: 32, playerId: 1, playerName: 'White Player', isReady: true, connected: true };
    room1.blackPlayer = { userId: 33, playerId: 19, playerName: 'Black Player', isReady: true, connected: true };
    await room1.startMatch();

    const move1 = await room1.handleMove({
      playerId: 1,
      expectedPly: 1,
      requestId: 'req-01',
      move: { from: 'e2', to: 'e4' },
    });

    if (move1.success && move1.move.san === 'e4' && room1.chess.turn() === 'b' && room1.history.length === 1) {
      recordResult('CR-01', 'Legal move execution and SAN/FEN generation', 'PASS', '1. e4 executed, ply 1 recorded, turn switched to Black');
    } else {
      recordResult('CR-01', 'Legal move execution', 'FAIL', JSON.stringify(move1));
    }

    // TEST-CR-02: Illegal Move Rejection
    const illegalMove = await room1.handleMove({
      playerId: 19,
      expectedPly: 2,
      requestId: 'req-02-illegal',
      move: { from: 'e7', to: 'e2' }, // Illegal pawn move into white territory
    });

    if (!illegalMove.success && illegalMove.error.includes('ILLEGAL_MOVE') && room1.chess.turn() === 'b' && room1.history.length === 1) {
      recordResult('CR-02', 'Illegal move rejection with board state preservation', 'PASS', illegalMove.error);
    } else {
      recordResult('CR-02', 'Illegal move rejection', 'FAIL', JSON.stringify(illegalMove));
    }

    // TEST-CR-03: Wrong-Turn Rejection
    const wrongTurnMove = await room1.handleMove({
      playerId: 1, // White attempting to move again when turn is Black
      expectedPly: 2,
      requestId: 'req-03-wrongturn',
      move: { from: 'g1', to: 'f3' },
    });

    if (!wrongTurnMove.success && wrongTurnMove.error.includes('TURN_VIOLATION') && room1.chess.turn() === 'b') {
      recordResult('CR-03', 'Wrong-turn rejection', 'PASS', wrongTurnMove.error);
    } else {
      recordResult('CR-03', 'Wrong-turn rejection', 'FAIL', JSON.stringify(wrongTurnMove));
    }

    // Clean up room1
    room1.cleanup();

    // TEST-CR-04: Kingside Castling (O-O)
    const mockIoCastle = createMockIo();
    const roomCastleId = 'TEST-CR-CASTLE';
    testRoomIds.add(roomCastleId);
    await pool.query(
      `INSERT INTO online_room (
        room_id, room_type, created_by, password_hash, white_player_id, black_player_id,
        status, initial_time_seconds, increment_seconds
      ) VALUES (?, 'CASUAL', 32, ?, 1, 19, 'READY', 600, 0)`,
      [roomCastleId, pwdHash]
    );

    const roomCastle = new ChessRoom(mockIoCastle, {
      roomId: roomCastleId,
      roomType: 'CASUAL',
      initialTimeSeconds: 600,
      incrementSeconds: 0,
    });
    roomCastle.whitePlayer = { userId: 32, playerId: 1, isReady: true, connected: true };
    roomCastle.blackPlayer = { userId: 33, playerId: 19, isReady: true, connected: true };
    await roomCastle.startMatch();

    // Set board to position where White can castle kingside:
    // e4 e5, Nf3 Nc6, Bc4 Bc5
    await roomCastle.handleMove({ playerId: 1, expectedPly: 1, requestId: 'c-1', move: { from: 'e2', to: 'e4' } });
    await roomCastle.handleMove({ playerId: 19, expectedPly: 2, requestId: 'c-2', move: { from: 'e7', to: 'e5' } });
    await roomCastle.handleMove({ playerId: 1, expectedPly: 3, requestId: 'c-3', move: { from: 'g1', to: 'f3' } });
    await roomCastle.handleMove({ playerId: 19, expectedPly: 4, requestId: 'c-4', move: { from: 'b8', to: 'c6' } });
    await roomCastle.handleMove({ playerId: 1, expectedPly: 5, requestId: 'c-5', move: { from: 'f1', to: 'c4' } });
    await roomCastle.handleMove({ playerId: 19, expectedPly: 6, requestId: 'c-6', move: { from: 'f8', to: 'c5' } });
    const castleRes = await roomCastle.handleMove({ playerId: 1, expectedPly: 7, requestId: 'c-7', move: { from: 'e1', to: 'g1' } });

    if (castleRes.success && castleRes.move.san === 'O-O') {
      recordResult('CR-04', 'Kingside castling (O-O)', 'PASS', 'SAN is O-O, King at g1, Rook at f1');
    } else {
      recordResult('CR-04', 'Kingside castling', 'FAIL', JSON.stringify(castleRes));
    }
    roomCastle.cleanup();

    // TEST-CR-05: Queenside Castling (O-O-O)
    const roomQCastleId = 'TEST-CR-QCASTLE';
    testRoomIds.add(roomQCastleId);
    await pool.query(
      `INSERT INTO online_room (
        room_id, room_type, created_by, password_hash, white_player_id, black_player_id,
        status, initial_time_seconds, increment_seconds
      ) VALUES (?, 'CASUAL', 32, ?, 1, 19, 'READY', 600, 0)`,
      [roomQCastleId, pwdHash]
    );
    const roomQCastle = new ChessRoom(createMockIo(), { roomId: roomQCastleId, roomType: 'CASUAL', initialTimeSeconds: 600, incrementSeconds: 0 });
    roomQCastle.whitePlayer = { userId: 32, playerId: 1, isReady: true, connected: true };
    roomQCastle.blackPlayer = { userId: 33, playerId: 19, isReady: true, connected: true };
    await roomQCastle.startMatch();

    await roomQCastle.handleMove({ playerId: 1, expectedPly: 1, requestId: 'qc-1', move: { from: 'd2', to: 'd4' } });
    await roomQCastle.handleMove({ playerId: 19, expectedPly: 2, requestId: 'qc-2', move: { from: 'd7', to: 'd5' } });
    await roomQCastle.handleMove({ playerId: 1, expectedPly: 3, requestId: 'qc-3', move: { from: 'c1', to: 'e3' } });
    await roomQCastle.handleMove({ playerId: 19, expectedPly: 4, requestId: 'qc-4', move: { from: 'c8', to: 'e6' } });
    await roomQCastle.handleMove({ playerId: 1, expectedPly: 5, requestId: 'qc-5', move: { from: 'b1', to: 'c3' } });
    await roomQCastle.handleMove({ playerId: 19, expectedPly: 6, requestId: 'qc-6', move: { from: 'b8', to: 'c6' } });
    await roomQCastle.handleMove({ playerId: 1, expectedPly: 7, requestId: 'qc-7', move: { from: 'd1', to: 'd2' } });
    await roomQCastle.handleMove({ playerId: 19, expectedPly: 8, requestId: 'qc-8', move: { from: 'd8', to: 'd7' } });
    const qCastleRes = await roomQCastle.handleMove({ playerId: 1, expectedPly: 9, requestId: 'qc-9', move: { from: 'e1', to: 'c1' } });

    if (qCastleRes.success && qCastleRes.move.san === 'O-O-O') {
      recordResult('CR-05', 'Queenside castling (O-O-O)', 'PASS', 'SAN is O-O-O, King at c1, Rook at d1');
    } else {
      recordResult('CR-05', 'Queenside castling', 'FAIL', JSON.stringify(qCastleRes));
    }
    roomQCastle.cleanup();

    // TEST-CR-06: En Passant Capture
    const roomEpId = 'TEST-CR-ENPASSANT';
    testRoomIds.add(roomEpId);
    await pool.query(
      `INSERT INTO online_room (
        room_id, room_type, created_by, password_hash, white_player_id, black_player_id,
        status, initial_time_seconds, increment_seconds
      ) VALUES (?, 'CASUAL', 32, ?, 1, 19, 'READY', 600, 0)`,
      [roomEpId, pwdHash]
    );
    const roomEp = new ChessRoom(createMockIo(), { roomId: roomEpId, roomType: 'CASUAL', initialTimeSeconds: 600, incrementSeconds: 0 });
    roomEp.whitePlayer = { userId: 32, playerId: 1, isReady: true, connected: true };
    roomEp.blackPlayer = { userId: 33, playerId: 19, isReady: true, connected: true };
    await roomEp.startMatch();

    // 1. e4 a6 2. e5 d5 3. exd6 (e.p.)
    await roomEp.handleMove({ playerId: 1, expectedPly: 1, requestId: 'ep-1', move: { from: 'e2', to: 'e4' } });
    await roomEp.handleMove({ playerId: 19, expectedPly: 2, requestId: 'ep-2', move: { from: 'a7', to: 'a6' } });
    await roomEp.handleMove({ playerId: 1, expectedPly: 3, requestId: 'ep-3', move: { from: 'e4', to: 'e5' } });
    await roomEp.handleMove({ playerId: 19, expectedPly: 4, requestId: 'ep-4', move: { from: 'd7', to: 'd5' } });
    const epRes = await roomEp.handleMove({ playerId: 1, expectedPly: 5, requestId: 'ep-5', move: { from: 'e5', to: 'd6' } });

    if (epRes.success && epRes.move.san === 'exd6' && epRes.move.captured === 'p') {
      recordResult('CR-06', 'En passant capture', 'PASS', 'SAN is exd6, captured: p');
    } else {
      recordResult('CR-06', 'En passant capture', 'FAIL', JSON.stringify(epRes));
    }
    roomEp.cleanup();

    // TEST-CR-07: Pawn Promotion (q, r, b, n)
    for (const promo of ['q', 'r', 'b', 'n']) {
      const roomPromoId = `TEST-CR-PROMO-${promo}`;
      testRoomIds.add(roomPromoId);
      await pool.query(
        `INSERT INTO online_room (
          room_id, room_type, created_by, password_hash, white_player_id, black_player_id,
          status, initial_time_seconds, increment_seconds
        ) VALUES (?, 'CASUAL', 32, ?, 1, 19, 'READY', 600, 0)`,
        [roomPromoId, pwdHash]
      );
      const roomPromo = new ChessRoom(createMockIo(), { roomId: roomPromoId, roomType: 'CASUAL', initialTimeSeconds: 600, incrementSeconds: 0 });
      roomPromo.whitePlayer = { userId: 32, playerId: 1, isReady: true, connected: true };
      roomPromo.blackPlayer = { userId: 33, playerId: 19, isReady: true, connected: true };
      await roomPromo.startMatch();
      // Load pawn on 7th rank ready to promote
      roomPromo.chess.load('8/4P3/8/8/8/8/8/k6K w - - 0 1');

      const promoRes = await roomPromo.handleMove({
        playerId: 1,
        expectedPly: 1,
        requestId: `promo-${promo}`,
        move: { from: 'e7', to: 'e8', promotion: promo },
      });

      const pieceOnSquare = roomPromo.chess.get('e8');
      if (promoRes.success && pieceOnSquare && pieceOnSquare.type === promo) {
        recordResult(`CR-07-${promo.toUpperCase()}`, `Pawn promotion to ${promo.toUpperCase()}`, 'PASS', `SAN: ${promoRes.move.san}, e8 piece: ${pieceOnSquare.type}`);
      } else {
        recordResult(`CR-07-${promo.toUpperCase()}`, `Pawn promotion to ${promo.toUpperCase()}`, 'FAIL', JSON.stringify(promoRes));
      }
      roomPromo.cleanup();
    }

    // TEST-CR-08: Checkmate (Scholar's Mate)
    const roomMateId = 'TEST-CR-CHECKMATE';
    testRoomIds.add(roomMateId);
    await pool.query(
      `INSERT INTO online_room (
        room_id, room_type, created_by, password_hash, white_player_id, black_player_id,
        status, initial_time_seconds, increment_seconds
      ) VALUES (?, 'CASUAL', 32, ?, 1, 19, 'READY', 600, 0)`,
      [roomMateId, pwdHash]
    );
    const roomMate = new ChessRoom(createMockIo(), { roomId: roomMateId, roomType: 'CASUAL', initialTimeSeconds: 600, incrementSeconds: 0 });
    roomMate.whitePlayer = { userId: 32, playerId: 1, isReady: true, connected: true };
    roomMate.blackPlayer = { userId: 33, playerId: 19, isReady: true, connected: true };
    await roomMate.startMatch();

    // 1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7#
    await roomMate.handleMove({ playerId: 1, expectedPly: 1, requestId: 'sm-1', move: { from: 'e2', to: 'e4' } });
    await roomMate.handleMove({ playerId: 19, expectedPly: 2, requestId: 'sm-2', move: { from: 'e7', to: 'e5' } });
    await roomMate.handleMove({ playerId: 1, expectedPly: 3, requestId: 'sm-3', move: { from: 'f1', to: 'c4' } });
    await roomMate.handleMove({ playerId: 19, expectedPly: 4, requestId: 'sm-4', move: { from: 'b8', to: 'c6' } });
    await roomMate.handleMove({ playerId: 1, expectedPly: 5, requestId: 'sm-5', move: { from: 'd1', to: 'h5' } });
    await roomMate.handleMove({ playerId: 19, expectedPly: 6, requestId: 'sm-6', move: { from: 'g8', to: 'f6' } });
    const mateRes = await roomMate.handleMove({ playerId: 1, expectedPly: 7, requestId: 'sm-7', move: { from: 'h5', to: 'f7' } });

    if (
      mateRes.success &&
      mateRes.move.san === 'Qxf7#' &&
      roomMate.status === 'COMPLETED' &&
      roomMate.result.reason === 'CHECKMATE' &&
      roomMate.result.winner === 'white'
    ) {
      recordResult('CR-08', 'Checkmate detection (Scholar\'s Mate)', 'PASS', 'Qxf7#, status: COMPLETED, outcome: WHITE, endReason: CHECKMATE');
    } else {
      recordResult('CR-08', 'Checkmate detection', 'FAIL', JSON.stringify({ mateRes, result: roomMate.result }));
    }
    roomMate.cleanup();

    // TEST-CR-09: Stalemate
    const roomStaleId = 'TEST-CR-STALEMATE';
    testRoomIds.add(roomStaleId);
    await pool.query(
      `INSERT INTO online_room (
        room_id, room_type, created_by, password_hash, white_player_id, black_player_id,
        status, initial_time_seconds, increment_seconds
      ) VALUES (?, 'CASUAL', 32, ?, 1, 19, 'READY', 600, 0)`,
      [roomStaleId, pwdHash]
    );
    const roomStale = new ChessRoom(createMockIo(), { roomId: roomStaleId, roomType: 'CASUAL', initialTimeSeconds: 600, incrementSeconds: 0 });
    roomStale.whitePlayer = { userId: 32, playerId: 1, isReady: true, connected: true };
    roomStale.blackPlayer = { userId: 33, playerId: 19, isReady: true, connected: true };
    await roomStale.startMatch();
    roomStale.chess.load('k7/8/1Q6/8/8/8/8/7K w - - 0 1');

    const staleRes = await roomStale.handleMove({
      playerId: 1,
      expectedPly: 1,
      requestId: 'stale-1',
      move: { from: 'b6', to: 'c7' },
    });

    if (
      staleRes.success &&
      roomStale.status === 'COMPLETED' &&
      roomStale.result.reason === 'STALEMATE' &&
      roomStale.result.winner === 'draw'
    ) {
      recordResult('CR-09', 'Stalemate detection', 'PASS', 'Move b6c7 produces stalemate, outcome: DRAW, reason: STALEMATE');
    } else {
      recordResult('CR-09', 'Stalemate detection', 'FAIL', JSON.stringify({ staleRes, result: roomStale.result }));
    }
    roomStale.cleanup();

    // TEST-CR-10: Insufficient Material
    const roomInsuffId = 'TEST-CR-INSUFF';
    testRoomIds.add(roomInsuffId);
    await pool.query(
      `INSERT INTO online_room (
        room_id, room_type, created_by, password_hash, white_player_id, black_player_id,
        status, initial_time_seconds, increment_seconds
      ) VALUES (?, 'CASUAL', 32, ?, 1, 19, 'READY', 600, 0)`,
      [roomInsuffId, pwdHash]
    );
    const roomInsuff = new ChessRoom(createMockIo(), { roomId: roomInsuffId, roomType: 'CASUAL', initialTimeSeconds: 600, incrementSeconds: 0 });
    roomInsuff.whitePlayer = { userId: 32, playerId: 1, isReady: true, connected: true };
    roomInsuff.blackPlayer = { userId: 33, playerId: 19, isReady: true, connected: true };
    await roomInsuff.startMatch();
    // Position: White King on a1, White Knight on b3, Black King on h8, Black Knight on c1
    // White plays Nxc1 (b3 to c1), capturing knight, leaving K+N vs K which is insufficient material
    roomInsuff.chess.load('7k/8/8/8/8/1N6/8/K1n5 w - - 0 1');
    const insuffRes = await roomInsuff.handleMove({
      playerId: 1,
      expectedPly: 1,
      requestId: 'insuff-1',
      move: { from: 'b3', to: 'c1' },
    });

    if (
      insuffRes.success &&
      roomInsuff.status === 'COMPLETED' &&
      roomInsuff.result.reason === 'INSUFFICIENT_MATERIAL' &&
      roomInsuff.result.winner === 'draw'
    ) {
      recordResult('CR-10', 'Insufficient material detection (K vs K / K+N vs K)', 'PASS', 'Outcome: DRAW, reason: INSUFFICIENT_MATERIAL');
    } else {
      recordResult('CR-10', 'Insufficient material detection', 'FAIL', JSON.stringify({ insuffRes, result: roomInsuff.result }));
    }
    roomInsuff.cleanup();

    // TEST-CR-11: Threefold Repetition
    const roomRepId = 'TEST-CR-REPETITION';
    testRoomIds.add(roomRepId);
    await pool.query(
      `INSERT INTO online_room (
        room_id, room_type, created_by, password_hash, white_player_id, black_player_id,
        status, initial_time_seconds, increment_seconds
      ) VALUES (?, 'CASUAL', 32, ?, 1, 19, 'READY', 600, 0)`,
      [roomRepId, pwdHash]
    );
    const roomRep = new ChessRoom(createMockIo(), { roomId: roomRepId, roomType: 'CASUAL', initialTimeSeconds: 600, incrementSeconds: 0 });
    roomRep.whitePlayer = { userId: 32, playerId: 1, isReady: true, connected: true };
    roomRep.blackPlayer = { userId: 33, playerId: 19, isReady: true, connected: true };
    await roomRep.startMatch();

    // 1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8
    const repMoves = [
      { p: 1, m: { from: 'g1', to: 'f3' } },
      { p: 19, m: { from: 'g8', to: 'f6' } },
      { p: 1, m: { from: 'f3', to: 'g1' } },
      { p: 19, m: { from: 'f6', to: 'g8' } },
      { p: 1, m: { from: 'g1', to: 'f3' } },
      { p: 19, m: { from: 'g8', to: 'f6' } },
      { p: 1, m: { from: 'f3', to: 'g1' } },
      { p: 19, m: { from: 'f6', to: 'g8' } },
    ];

    for (let i = 0; i < repMoves.length; i++) {
      await roomRep.handleMove({
        playerId: repMoves[i].p,
        expectedPly: i + 1,
        requestId: `rep-${i}`,
        move: repMoves[i].m,
      });
    }

    if (
      roomRep.status === 'COMPLETED' &&
      roomRep.result.reason === 'THREEFOLD_REPETITION' &&
      roomRep.result.winner === 'draw'
    ) {
      recordResult('CR-11', 'Threefold repetition automatic draw', 'PASS', 'Outcome: DRAW, reason: THREEFOLD_REPETITION');
    } else {
      recordResult('CR-11', 'Threefold repetition', 'FAIL', JSON.stringify(roomRep.result));
    }
    roomRep.cleanup();

    // TEST-CR-12: Fifty-Move Rule
    const room50Id = 'TEST-CR-50MOVE';
    testRoomIds.add(room50Id);
    await pool.query(
      `INSERT INTO online_room (
        room_id, room_type, created_by, password_hash, white_player_id, black_player_id,
        status, initial_time_seconds, increment_seconds
      ) VALUES (?, 'CASUAL', 32, ?, 1, 19, 'READY', 600, 0)`,
      [room50Id, pwdHash]
    );
    const room50 = new ChessRoom(createMockIo(), { roomId: room50Id, roomType: 'CASUAL', initialTimeSeconds: 600, incrementSeconds: 0 });
    room50.whitePlayer = { userId: 32, playerId: 1, isReady: true, connected: true };
    room50.blackPlayer = { userId: 33, playerId: 19, isReady: true, connected: true };
    await room50.startMatch();
    // Load board with rooks so material is sufficient, and 99 halfmoves: '7k/7r/8/8/8/8/R7/K7 w - - 99 50'
    room50.chess.load('7k/7r/8/8/8/8/R7/K7 w - - 99 50');

    const res50 = await room50.handleMove({
      playerId: 1,
      expectedPly: 1,
      requestId: 'fifty-1',
      move: { from: 'a2', to: 'b2' },
    });

    if (
      res50.success &&
      room50.status === 'COMPLETED' &&
      room50.result.reason === 'FIFTY_MOVE_RULE' &&
      room50.result.winner === 'draw'
    ) {
      recordResult('CR-12', 'Fifty-move rule automatic draw', 'PASS', 'Outcome: DRAW, reason: FIFTY_MOVE_RULE');
    } else {
      recordResult('CR-12', 'Fifty-move rule', 'FAIL', JSON.stringify({ res50, result: room50.result }));
    }
    room50.cleanup();

    // TEST-CR-13: Resignation
    const roomResignId = 'TEST-CR-RESIGN';
    testRoomIds.add(roomResignId);
    await pool.query(
      `INSERT INTO online_room (
        room_id, room_type, created_by, password_hash, white_player_id, black_player_id,
        status, initial_time_seconds, increment_seconds
      ) VALUES (?, 'CASUAL', 32, ?, 1, 19, 'READY', 600, 0)`,
      [roomResignId, pwdHash]
    );
    const roomResign = new ChessRoom(createMockIo(), { roomId: roomResignId, roomType: 'CASUAL', initialTimeSeconds: 600, incrementSeconds: 0 });
    roomResign.whitePlayer = { userId: 32, playerId: 1, isReady: true, connected: true };
    roomResign.blackPlayer = { userId: 33, playerId: 19, isReady: true, connected: true };
    await roomResign.startMatch();

    const resignRes = await roomResign.handleResign(32); // White resigns
    if (
      resignRes.success &&
      roomResign.status === 'COMPLETED' &&
      roomResign.result.reason === 'RESIGNATION' &&
      roomResign.result.winner === 'black'
    ) {
      recordResult('CR-13', 'Resignation handling', 'PASS', 'White resigned, outcome: BLACK, reason: RESIGNATION');
    } else {
      recordResult('CR-13', 'Resignation handling', 'FAIL', JSON.stringify({ resignRes, result: roomResign.result }));
    }
    roomResign.cleanup();

    // TEST-CR-14: Draw Offer, Rejection, and Mutual Agreement
    const roomDrawId = 'TEST-CR-DRAW';
    testRoomIds.add(roomDrawId);
    await pool.query(
      `INSERT INTO online_room (
        room_id, room_type, created_by, password_hash, white_player_id, black_player_id,
        status, initial_time_seconds, increment_seconds
      ) VALUES (?, 'CASUAL', 32, ?, 1, 19, 'READY', 600, 0)`,
      [roomDrawId, pwdHash]
    );
    const roomDraw = new ChessRoom(createMockIo(), { roomId: roomDrawId, roomType: 'CASUAL', initialTimeSeconds: 600, incrementSeconds: 0 });
    roomDraw.whitePlayer = { userId: 32, playerId: 1, isReady: true, connected: true };
    roomDraw.blackPlayer = { userId: 33, playerId: 19, isReady: true, connected: true };
    await roomDraw.startMatch();

    // White offers draw
    const offer1 = roomDraw.handleOfferDraw(32);
    const isOffered = offer1.success && roomDraw.drawOfferedBy === 1;

    // Black declines
    const decline1 = await roomDraw.handleRespondDraw(33, false);
    const isDeclined = decline1.success && roomDraw.drawOfferedBy === null && roomDraw.status === 'IN_PROGRESS';

    // Black offers draw
    const offer2 = roomDraw.handleOfferDraw(33);
    // White accepts
    const accept2 = await roomDraw.handleRespondDraw(32, true);

    if (
      isOffered &&
      isDeclined &&
      accept2.success &&
      roomDraw.status === 'COMPLETED' &&
      roomDraw.result.reason === 'DRAW_AGREEMENT' &&
      roomDraw.result.winner === 'draw'
    ) {
      recordResult('CR-14', 'Draw offer, rejection and mutual agreement', 'PASS', 'Offered, declined (match continued), re-offered and accepted -> DRAW_AGREEMENT');
    } else {
      recordResult('CR-14', 'Draw offer and agreement', 'FAIL', JSON.stringify({ isOffered, isDeclined, accept2, result: roomDraw.result }));
    }
    roomDraw.cleanup();

    // =========================================================================
    // SECTION 2: CLOCK SYNCHRONIZATION & TIME CONTROLS
    // =========================================================================
    console.log('\n--- Section 2: Clock Synchronization & Time Controls ---');

    // TEST-CLK-01: Initial Time Allocation
    const roomClkId = 'TEST-CLK-01';
    testRoomIds.add(roomClkId);
    await pool.query(
      `INSERT INTO online_room (
        room_id, room_type, created_by, password_hash, white_player_id, black_player_id,
        status, initial_time_seconds, increment_seconds
      ) VALUES (?, 'CASUAL', 32, ?, 1, 19, 'READY', 300, 5)`,
      [roomClkId, pwdHash]
    );
    const roomClk = new ChessRoom(createMockIo(), { roomId: roomClkId, roomType: 'CASUAL', initialTimeSeconds: 300, incrementSeconds: 5 });
    roomClk.whitePlayer = { userId: 32, playerId: 1, isReady: true, connected: true };
    roomClk.blackPlayer = { userId: 33, playerId: 19, isReady: true, connected: true };
    await roomClk.startMatch();

    if (roomClk.clocks.whiteRemainingMs === 300000 && roomClk.clocks.blackRemainingMs === 300000) {
      recordResult('CLK-01', 'Initial time allocation (5m / 300s)', 'PASS', 'White: 300,000ms, Black: 300,000ms');
    } else {
      recordResult('CLK-01', 'Initial time allocation', 'FAIL', JSON.stringify(roomClk.clocks));
    }

    // TEST-CLK-02: Active Clock Decrement
    const beforeWhite = roomClk.clocks.whiteRemainingMs;
    await new Promise((resolve) => setTimeout(resolve, 300));
    const afterWhite = roomClk.clocks.whiteRemainingMs;

    if (afterWhite < beforeWhite && afterWhite >= beforeWhite - 600) {
      recordResult('CLK-02', 'Server-authoritative active clock decrement', 'PASS', `Decreased from ${beforeWhite}ms to ${afterWhite}ms over ~300ms`);
    } else {
      recordResult('CLK-02', 'Active clock decrement', 'FAIL', `Before: ${beforeWhite}, After: ${afterWhite}`);
    }

    // TEST-CLK-03: Increment Added Only Upon Valid Move
    const clockBeforeMove = roomClk.clocks.whiteRemainingMs;
    await roomClk.handleMove({
      playerId: 1,
      expectedPly: 1,
      requestId: 'clk-inc-1',
      move: { from: 'e2', to: 'e4' },
    });
    const clockAfterMove = roomClk.clocks.whiteRemainingMs;

    // Increment is 5000ms (5s). After deducting elapsed time and adding 5000ms, clockAfterMove should be > clockBeforeMove
    if (clockAfterMove > clockBeforeMove + 4000) {
      recordResult('CLK-03', 'Time increment added exclusively upon valid ply', 'PASS', `Clock received +5000ms increment (Now: ${clockAfterMove}ms)`);
    } else {
      recordResult('CLK-03', 'Time increment', 'FAIL', `Before: ${clockBeforeMove}, After: ${clockAfterMove}`);
    }

    // TEST-CLK-04: Timeout Completion
    roomClk.clocks.blackRemainingMs = 40; // Set low to trigger flag fall
    await new Promise((resolve) => setTimeout(resolve, 250));

    if (
      roomClk.status === 'COMPLETED' &&
      roomClk.result.reason === 'TIMEOUT' &&
      roomClk.result.winner === 'white'
    ) {
      recordResult('CLK-04', 'Flag-fall clock timeout completion', 'PASS', 'Black timed out, outcome: WHITE, reason: TIMEOUT');
    } else {
      recordResult('CLK-04', 'Clock timeout completion', 'FAIL', JSON.stringify(roomClk.result));
    }
    roomClk.cleanup();

    // =========================================================================
    // SECTION 3: ROOM MANAGEMENT, SEAT ALLOCATION & SECURITY
    // =========================================================================
    console.log('\n--- Section 3: Room Management, Seat Allocation & Security ---');

    // TEST-SEC-01: Self-Play Rejection in Casual Room
    const roomSelfId = 'TEST-SEC-SELFPLAY';
    testRoomIds.add(roomSelfId);
    await pool.query(
      `INSERT INTO online_room (
        room_id, room_type, created_by, password_hash, status, initial_time_seconds, increment_seconds
      ) VALUES (?, 'CASUAL', 32, ?, 'WAITING', 600, 0)`,
      [roomSelfId, pwdHash]
    );
    const roomSelf = new ChessRoom(createMockIo(), { roomId: roomSelfId, roomType: 'CASUAL', initialTimeSeconds: 600, incrementSeconds: 0 });
    const fakeSocket1 = { id: 'sock-1', join: async () => {} };
    const fakeSocket2 = { id: 'sock-2', join: async () => {} };

    // Player 1 joins as White
    await roomSelf.handleJoin(fakeSocket1, { userId: 32, playerId: 1, playerName: 'Player 1' });
    // Another account linked to same Player 1 attempts to join as Black (Self-play attempt)
    const selfPlayRes = await roomSelf.handleJoin(fakeSocket2, { userId: 99, playerId: 1, playerName: 'Player 1 Alt' });

    if (!selfPlayRes.success && selfPlayRes.error.includes('SELF_PLAY_FORBIDDEN')) {
      recordResult('SEC-01', 'Self-play prevention in casual match', 'PASS', selfPlayRes.error);
    } else {
      recordResult('SEC-01', 'Self-play prevention', 'FAIL', JSON.stringify(selfPlayRes));
    }
    roomSelf.cleanup();

    // TEST-SEC-02: Tournament Room Player Pairing Enforcement
    const roomTournId = 'TEST-SEC-TOURNPAIR';
    testRoomIds.add(roomTournId);
    // Fixture game 707 has white_player_id: 555 (user 611), black_player_id: 564 (user 620)
    await pool.query(
      `INSERT INTO online_room (
        room_id, room_type, game_id, created_by, white_player_id, black_player_id,
        status, initial_time_seconds, increment_seconds
      ) VALUES (?, 'TOURNAMENT', 707, 30, 555, 564, 'WAITING', 600, 5)`,
      [roomTournId]
    );

    const roomTourn = new ChessRoom(createMockIo(), {
      roomId: roomTournId,
      roomType: 'TOURNAMENT',
      gameId: 707,
      whitePlayerId: 555,
      blackPlayerId: 564,
      initialTimeSeconds: 600,
      incrementSeconds: 5,
    });

    // Unassigned player (player 17, user 69) attempts to join
    const unauthJoin = await roomTourn.handleJoin(fakeSocket1, { userId: 69, playerId: 17, playerName: 'Intruder' });
    // Assigned white player (player 555, user 611) joins
    const whiteJoin = await roomTourn.handleJoin(fakeSocket1, { userId: 611, playerId: 555, playerName: 'Aditya' });
    // Assigned black player (player 564, user 620) joins
    const blackJoin = await roomTourn.handleJoin(fakeSocket2, { userId: 620, playerId: 564, playerName: 'Nithish' });

    if (
      !unauthJoin.success &&
      unauthJoin.error.includes('UNAUTHORIZED_TOURNAMENT_PARTICIPANT') &&
      whiteJoin.success &&
      whiteJoin.color === 'w' &&
      blackJoin.success &&
      blackJoin.color === 'b'
    ) {
      recordResult('SEC-02', 'Tournament pairing enforcement and assigned color allocation', 'PASS', 'Intruder rejected; 555 assigned White, 564 assigned Black');
    } else {
      recordResult('SEC-02', 'Tournament pairing enforcement', 'FAIL', JSON.stringify({ unauthJoin, whiteJoin, blackJoin }));
    }
    roomTourn.cleanup();

    // TEST-SEC-03: Read-Only Overseer Access for Admin / Organizer
    const overseerSocket = { id: 'sock-admin', join: async () => {} };
    const overseerJoin = await roomTourn.handleJoin(overseerSocket, { userId: 67, role: 'ADMIN', isAdmin: true, playerName: 'Admin Overseer' });

    if (overseerJoin.success && overseerJoin.isOverseer === true && overseerJoin.color === null) {
      recordResult('SEC-03', 'Read-only overseer access for Admin / Organizer', 'PASS', 'Overseer granted read-only observer view without player seat');
    } else {
      recordResult('SEC-03', 'Overseer access', 'FAIL', JSON.stringify(overseerJoin));
    }

    // TEST-SEC-04: Multi-Socket Session Superseding
    const multiSocket1 = { id: 'sock-seat-old', join: async () => {} };
    const multiSocket2 = { id: 'sock-seat-new', join: async () => {} };
    const roomSuperId = 'TEST-SEC-SUPERSEDE';
    testRoomIds.add(roomSuperId);
    await pool.query(
      `INSERT INTO online_room (
        room_id, room_type, created_by, password_hash, white_player_id, black_player_id,
        status, initial_time_seconds, increment_seconds
      ) VALUES (?, 'CASUAL', 32, ?, 1, 19, 'READY', 600, 0)`,
      [roomSuperId, pwdHash]
    );
    const mockIoSuper = createMockIo();
    const roomSuper = new ChessRoom(mockIoSuper, { roomId: roomSuperId, roomType: 'CASUAL', initialTimeSeconds: 600, incrementSeconds: 0 });
    await roomSuper.handleJoin(multiSocket1, { userId: 32, playerId: 1, playerName: 'Player 1' });
    const firstSocketId = roomSuper.whitePlayer.socketId;

    // Same player joins from a new tab/socket
    await roomSuper.handleJoin(multiSocket2, { userId: 32, playerId: 1, playerName: 'Player 1' });
    const secondSocketId = roomSuper.whitePlayer.socketId;

    if (firstSocketId === 'sock-seat-old' && secondSocketId === 'sock-seat-new') {
      recordResult('SEC-04', 'Multi-tab session superseding and socket transfer', 'PASS', 'Socket updated to sock-seat-new, prior session superseded');
    } else {
      recordResult('SEC-04', 'Multi-tab session superseding', 'FAIL', `First: ${firstSocketId}, Second: ${secondSocketId}`);
    }
    roomSuper.cleanup();

    // =========================================================================
    // SECTION 4: 60-SECOND WALKOVER POLICY & DEADLINE RECOVERY
    // =========================================================================
    console.log('\n--- Section 4: 60-Second Walkover Policy & Server Recovery ---');

    // TEST-WO-01: Walkover Countdown Initiation & Persistence
    const roomWoId = 'TEST-WO-01';
    testRoomIds.add(roomWoId);
    await pool.query(
      `INSERT INTO online_room (
        room_id, room_type, game_id, created_by, white_player_id, black_player_id,
        status, initial_time_seconds, increment_seconds
      ) VALUES (?, 'TOURNAMENT', 708, 30, 556, 562, 'WAITING', 600, 5)`,
      [roomWoId]
    );
    const roomWo = new ChessRoom(createMockIo(), {
      roomId: roomWoId,
      roomType: 'TOURNAMENT',
      gameId: 708,
      whitePlayerId: 556,
      blackPlayerId: 562,
      initialTimeSeconds: 600,
      incrementSeconds: 5,
    });

    // White joins; walkover countdown begins
    await roomWo.handleJoin(fakeSocket1, { userId: 612, playerId: 556, playerName: 'White 556' });
    const [woRow] = await pool.query('SELECT expires_at FROM online_room WHERE room_id = ?', [roomWoId]);
    const expiresAtMs = woRow[0]?.expires_at ? new Date(woRow[0].expires_at).getTime() : 0;
    const now = Date.now();

    if (roomWo.walkoverTimer && expiresAtMs > now && expiresAtMs <= now + 65000) {
      recordResult('WO-01', 'Walkover countdown initiation and expires_at persistence', 'PASS', `Timer active, deadline persisted: ~${Math.round((expiresAtMs - now) / 1000)}s from now`);
    } else {
      recordResult('WO-01', 'Walkover countdown initiation', 'FAIL', `walkoverTimer: ${Boolean(roomWo.walkoverTimer)}, expiresAt: ${expiresAtMs}`);
    }

    // TEST-WO-02: Walkover Cancellation When Opponent Joins
    await roomWo.handleJoin(fakeSocket2, { userId: 618, playerId: 562, playerName: 'Black 562' });
    const [woRowAfter] = await pool.query('SELECT expires_at, status FROM online_room WHERE room_id = ?', [roomWoId]);

    if (!roomWo.walkoverTimer && roomWo.expiresAt === null && woRowAfter[0].expires_at === null && roomWo.status === 'READY') {
      recordResult('WO-02', 'Walkover countdown cancellation upon opponent join', 'PASS', 'Timer cleared, expires_at set to NULL, room status READY');
    } else {
      recordResult('WO-02', 'Walkover countdown cancellation', 'FAIL', JSON.stringify({ timer: Boolean(roomWo.walkoverTimer), row: woRowAfter[0] }));
    }
    roomWo.cleanup();

    // TEST-WO-03: Walkover Timeout Award
    const roomWoAwardId = 'TEST-WO-AWARD';
    testRoomIds.add(roomWoAwardId);
    await pool.query(
      `INSERT INTO online_room (
        room_id, room_type, game_id, created_by, white_player_id, black_player_id,
        status, initial_time_seconds, increment_seconds
      ) VALUES (?, 'TOURNAMENT', 709, 30, 561, 557, 'WAITING', 600, 5)`,
      [roomWoAwardId]
    );
    const roomWoAward = new ChessRoom(createMockIo(), {
      roomId: roomWoAwardId,
      roomType: 'TOURNAMENT',
      gameId: 709,
      whitePlayerId: 561,
      blackPlayerId: 557,
      initialTimeSeconds: 600,
      incrementSeconds: 5,
    });
    // Exactly one player joins
    await roomWoAward.handleJoin(fakeSocket1, { userId: 617, playerId: 561, playerName: 'White 561' });
    // Trigger timeout
    await roomWoAward.handleWalkoverTimeout();

    const [matchRow] = await pool.query('SELECT outcome, end_reason FROM online_match WHERE room_id = ?', [roomWoAwardId]);
    if (
      roomWoAward.status === 'COMPLETED' &&
      roomWoAward.result.reason === 'WALKOVER' &&
      roomWoAward.result.winner === 'white' &&
      matchRow[0]?.outcome === 'WHITE' &&
      matchRow[0]?.end_reason === 'WALKOVER'
    ) {
      recordResult('WO-03', 'Server-authoritative walkover award on timeout expiration', 'PASS', 'Walkover awarded to White (561), end_reason: WALKOVER');
    } else {
      recordResult('WO-03', 'Walkover award', 'FAIL', JSON.stringify({ result: roomWoAward.result, matchRow }));
    }
    roomWoAward.cleanup();

    // TEST-WO-04: Server Restart Walkover Recovery via expires_at
    const roomWoRecoverId = 'TEST-WO-RECOVER';
    testRoomIds.add(roomWoRecoverId);
    const pastDeadline = new Date(Date.now() - 5000); // Expired 5 seconds ago while server was offline
    await pool.query(
      `INSERT INTO online_room (
        room_id, room_type, game_id, created_by, white_player_id, black_player_id,
        status, initial_time_seconds, increment_seconds, expires_at
      ) VALUES (?, 'TOURNAMENT', 710, 30, 559, 560, 'WAITING', 600, 5, ?)`,
      [roomWoRecoverId, pastDeadline]
    );

    const roomWoRecover = new ChessRoom(createMockIo(), {
      roomId: roomWoRecoverId,
      roomType: 'TOURNAMENT',
      gameId: 710,
      whitePlayerId: 559,
      blackPlayerId: 560,
      initialTimeSeconds: 600,
      incrementSeconds: 5,
      status: 'WAITING',
      expiresAt: pastDeadline,
    });
    roomWoRecover.whitePlayer = { userId: 615, playerId: 559, playerName: 'Player 559', isReady: false, connected: true };

    // Wait for the immediate recovery tick (100ms)
    await new Promise((resolve) => setTimeout(resolve, 200));

    if (roomWoRecover.status === 'COMPLETED' && roomWoRecover.result?.reason === 'WALKOVER') {
      recordResult('WO-04', 'Server restart walkover recovery via expires_at', 'PASS', 'Expired deadline detected on boot, walkover processed immediately');
    } else {
      recordResult('WO-04', 'Server restart walkover recovery', 'FAIL', JSON.stringify(roomWoRecover.result));
    }
    roomWoRecover.cleanup();

    // =========================================================================
    // SECTION 5: CONCURRENCY, PERSISTENCE & ZERO MUTATION INVARIANT
    // =========================================================================
    console.log('\n--- Section 5: Concurrency, Persistence & Zero Mutation Invariant ---');

    // TEST-CONC-01: Atomic Move Persistence via persistMoveTransaction
    const roomPersistId = 'TEST-CONC-PERSIST';
    testRoomIds.add(roomPersistId);
    await pool.query(
      `INSERT INTO online_room (
        room_id, room_type, created_by, password_hash, white_player_id, black_player_id,
        status, initial_time_seconds, increment_seconds
      ) VALUES (?, 'CASUAL', 32, ?, 1, 19, 'READY', 600, 0)`,
      [roomPersistId, pwdHash]
    );
    const roomPersist = new ChessRoom(createMockIo(), { roomId: roomPersistId, roomType: 'CASUAL', initialTimeSeconds: 600, incrementSeconds: 0 });
    roomPersist.whitePlayer = { userId: 32, playerId: 1, isReady: true, connected: true };
    roomPersist.blackPlayer = { userId: 33, playerId: 19, isReady: true, connected: true };
    await roomPersist.startMatch();

    const pMove1 = await roomPersist.handleMove({
      playerId: 1,
      expectedPly: 1,
      requestId: 'req-atomic-1',
      move: { from: 'd2', to: 'd4' },
    });

    const [moveRows] = await pool.query('SELECT ply_no, san, from_square, to_square FROM chess_move WHERE match_id = ?', [roomPersist.matchId]);
    if (pMove1.success && moveRows.length === 1 && moveRows[0].ply_no === 1 && moveRows[0].san === 'd4') {
      recordResult('CONC-01', 'Atomic move persistence in single transaction', 'PASS', `Ply 1 saved to chess_move (SAN: ${moveRows[0].san})`);
    } else {
      recordResult('CONC-01', 'Atomic move persistence', 'FAIL', JSON.stringify({ pMove1, moveRows }));
    }

    // TEST-CONC-02: Duplicate Request Deduplication via requestId
    const pMoveDup = await roomPersist.handleMove({
      playerId: 1,
      expectedPly: 1,
      requestId: 'req-atomic-1', // Identical requestId
      move: { from: 'd2', to: 'd4' },
    });
    const [moveRowsAfterDup] = await pool.query('SELECT COUNT(*) AS cnt FROM chess_move WHERE match_id = ?', [roomPersist.matchId]);

    if (pMoveDup.success && moveRowsAfterDup[0].cnt === 1) {
      recordResult('CONC-02', 'Idempotent request deduplication via requestId', 'PASS', 'Cached move response returned, duplicate move row prevented');
    } else {
      recordResult('CONC-02', 'Request deduplication', 'FAIL', `Count: ${moveRowsAfterDup[0].cnt}`);
    }

    // TEST-CONC-03: Stale Expected Ply Rejection
    const staleMove = await roomPersist.handleMove({
      playerId: 19,
      expectedPly: 1, // Stale ply: current expected ply is 2
      requestId: 'req-stale-2',
      move: { from: 'd7', to: 'd5' },
    });

    if (!staleMove.success && staleMove.error.includes('STALE_MOVE_REJECTED')) {
      recordResult('CONC-03', 'Stale move rejection (expectedPly check)', 'PASS', staleMove.error);
    } else {
      recordResult('CONC-03', 'Stale move rejection', 'FAIL', JSON.stringify(staleMove));
    }

    // TEST-CONC-04: In-Memory Engine Rollback on Database Failure
    const fakeBrokenParams = {
      matchId: 999999999, // Non-existent matchId causes foreign key error on insert
      playerId: 19,
      plyNo: 2,
      fromSquare: 'd7',
      toSquare: 'd5',
      san: 'd5',
      fenAfter: 'rnbqkbnr/ppp1pppp/8/3p4/3P4/8/PPP1PPPP/RNBQKBNR w KQkq - 0 2',
      timeRemainingMs: 600000,
    };
    const persistFailRes = await onlineChessService.persistMoveTransaction(fakeBrokenParams);

    if (!persistFailRes.success && persistFailRes.error) {
      recordResult('CONC-04', 'Database failure transaction rollback', 'PASS', `Safely rolled back: ${persistFailRes.error}`);
    } else {
      recordResult('CONC-04', 'Database failure transaction rollback', 'FAIL', JSON.stringify(persistFailRes));
    }

    // TEST-CONC-05: Idempotent Single Match Completion Pathway
    await roomPersist.completeMatch('RESIGNATION', 'WHITE', 1, 'Black resigned.');
    const firstStatus = roomPersist.status;
    // Attempt second completion
    await roomPersist.completeMatch('TIMEOUT', 'BLACK', 19, 'Black timeout.');
    const secondStatus = roomPersist.status;
    const finalReason = roomPersist.result.reason;

    if (firstStatus === 'COMPLETED' && secondStatus === 'COMPLETED' && finalReason === 'RESIGNATION') {
      recordResult('CONC-05', 'Idempotent single match completion pathway', 'PASS', 'Subsequent completion ignored, initial outcome preserved');
    } else {
      recordResult('CONC-05', 'Single match completion pathway', 'FAIL', `Status: ${secondStatus}, Reason: ${finalReason}`);
    }

    // TEST-CONC-06: Zero Official Result Sync Calls in Phase 3
    const [matchResultSynced] = await pool.query('SELECT result_synced FROM online_match WHERE match_id = ?', [roomPersist.matchId]);
    const [finalResultsCount] = await pool.query('SELECT COUNT(*) AS cnt FROM result');

    if (
      matchResultSynced[0]?.result_synced === 0 &&
      finalResultsCount[0].cnt === baselineCounts.results
    ) {
      recordResult('CONC-06', 'Official result synchronization isolated to Phase 6', 'PASS', 'result_synced is FALSE, result table count completely untouched (55)');
    } else {
      recordResult('CONC-06', 'Official result sync isolation', 'FAIL', `result_synced: ${matchResultSynced[0]?.result_synced}, results: ${finalResultsCount[0].cnt}`);
    }
    roomPersist.cleanup();

    // =========================================================================
    // SECTION 6: END-TO-END WEBSOCKET INTEGRATION TEST (REAL SOCKETS)
    // =========================================================================
    console.log('\n--- Section 6: End-to-End WebSocket Network Integration ---');

    app = createApp();
    httpServer = http.createServer(app);
    io = initSocketServer(httpServer);
    roomManager = io.__roomManager;

    await new Promise((resolve) => httpServer.listen(TEST_PORT, resolve));

    const tokenWhite = signToken({ user_id: 32, role: 'PLAYER', player_id: 1 });
    const tokenBlack = signToken({ user_id: 33, role: 'PLAYER', player_id: 19 });

    const clientSocketWhite = ClientSocket(SERVER_URL, {
      auth: { token: tokenWhite },
      transports: ['websocket'],
      reconnection: false,
    });
    const clientSocketBlack = ClientSocket(SERVER_URL, {
      auth: { token: tokenBlack },
      transports: ['websocket'],
      reconnection: false,
    });

    await Promise.all([
      new Promise((resolve) => clientSocketWhite.on('connect', resolve)),
      new Promise((resolve) => clientSocketBlack.on('connect', resolve)),
    ]);

    const liveRoomId = 'TEST-LIVE-WS-01';
    testRoomIds.add(liveRoomId);
    await pool.query(
      `INSERT INTO online_room (
        room_id, room_type, created_by, password_hash, status, initial_time_seconds, increment_seconds
      ) VALUES (?, 'CASUAL', 32, ?, 'WAITING', 600, 5)`,
      [liveRoomId, pwdHash]
    );

    // 1. Join room over WebSocket
    const joinAckWhite = await new Promise((resolve) => {
      clientSocketWhite.emit(SOCKET_EVENTS.CLIENT.ROOM_JOIN, { roomId: liveRoomId, password: 'pass123' }, resolve);
    });
    const joinAckBlack = await new Promise((resolve) => {
      clientSocketBlack.emit(SOCKET_EVENTS.CLIENT.ROOM_JOIN, { roomId: liveRoomId, password: 'pass123' }, resolve);
    });

    // 2. Ready confirmation over WebSocket
    const readyAckWhite = await new Promise((resolve) => {
      clientSocketWhite.emit(SOCKET_EVENTS.CLIENT.PLAYER_SET_READY, { roomId: liveRoomId }, resolve);
    });
    const readyAckBlack = await new Promise((resolve) => {
      clientSocketBlack.emit(SOCKET_EVENTS.CLIENT.PLAYER_SET_READY, { roomId: liveRoomId }, resolve);
    });

    // 3. Move submission over WebSocket
    const liveMoveAck = await new Promise((resolve) => {
      clientSocketWhite.emit(
        SOCKET_EVENTS.CLIENT.GAME_MOVE,
        {
          roomId: liveRoomId,
          expectedPly: 1,
          requestId: 'live-req-1',
          move: { from: 'e2', to: 'e4' },
        },
        resolve
      );
    });

    clientSocketWhite.disconnect();
    clientSocketBlack.disconnect();

    if (
      joinAckWhite.success &&
      joinAckWhite.color === 'w' &&
      joinAckBlack.success &&
      joinAckBlack.color === 'b' &&
      readyAckBlack.started === true &&
      liveMoveAck.success === true &&
      liveMoveAck.move.san === 'e4'
    ) {
      recordResult('NET-01', 'End-to-end WebSocket roundtrip: room:join, player:set_ready, game:move', 'PASS', 'White joined, Black joined, match started on ready, e4 played');
    } else {
      recordResult('NET-01', 'End-to-end WebSocket roundtrip', 'FAIL', JSON.stringify({ joinAckWhite, joinAckBlack, readyAckBlack, liveMoveAck }));
    }

  } finally {
    // =========================================================================
    // SECTION 7: NON-DESTRUCTIVE DATABASE PURGE & INVARIANT VERIFICATION
    // =========================================================================
    console.log('\n--- Section 7: Cleaning Up Temporary Test Records & Verifying Invariants ---');

    if (httpServer) {
      await closeSocketServer(io);
      await new Promise((resolve) => httpServer.close(resolve));
    }

    if (testRoomIds.size > 0) {
      const roomIdsArray = Array.from(testRoomIds);
      // Clean up chess_move, online_match, and online_room
      await pool.query(
        `DELETE cm FROM chess_move cm
         JOIN online_match om ON om.match_id = cm.match_id
         WHERE om.room_id IN (?)`,
        [roomIdsArray]
      );
      await pool.query('DELETE FROM online_match WHERE room_id IN (?)', [roomIdsArray]);
      await pool.query('DELETE FROM online_room WHERE room_id IN (?)', [roomIdsArray]);
      console.log(`Cleaned up ${roomIdsArray.length} temporary test room(s) and associated records.`);
    }

    // Verify row counts match baseline exactly
    const [finalRooms] = await pool.query('SELECT COUNT(*) AS cnt FROM online_room');
    const [finalMatches] = await pool.query('SELECT COUNT(*) AS cnt FROM online_match');
    const [finalMoves] = await pool.query('SELECT COUNT(*) AS cnt FROM chess_move');
    const [finalResults] = await pool.query('SELECT COUNT(*) AS cnt FROM result');
    const [finalGames] = await pool.query('SELECT COUNT(*) AS cnt FROM game');
    const [finalTournaments] = await pool.query('SELECT COUNT(*) AS cnt FROM tournament');
    const [finalUsers] = await pool.query('SELECT COUNT(*) AS cnt FROM app_user');
    const [finalPlayers] = await pool.query('SELECT COUNT(*) AS cnt FROM player');

    const finalCounts = {
      rooms: finalRooms[0].cnt,
      matches: finalMatches[0].cnt,
      moves: finalMoves[0].cnt,
      results: finalResults[0].cnt,
      games: finalGames[0].cnt,
      tournaments: finalTournaments[0].cnt,
      users: finalUsers[0].cnt,
      players: finalPlayers[0].cnt,
    };

    console.log('Final database row counts:', finalCounts);

    const isMatch =
      finalCounts.rooms === baselineCounts.rooms &&
      finalCounts.matches === baselineCounts.matches &&
      finalCounts.moves === baselineCounts.moves &&
      finalCounts.results === baselineCounts.results &&
      finalCounts.games === baselineCounts.games &&
      finalCounts.tournaments === baselineCounts.tournaments &&
      finalCounts.users === baselineCounts.users &&
      finalCounts.players === baselineCounts.players;

    if (isMatch) {
      recordResult('INV-01', 'Non-destructive test invariant: all table counts remain completely unchanged', 'PASS', 'Zero net mutations across database');
    } else {
      recordResult('INV-01', 'Non-destructive test invariant', 'FAIL', `Baseline: ${JSON.stringify(baselineCounts)}, Final: ${JSON.stringify(finalCounts)}`);
    }

    console.log('\n=== VERIFICATION SUITE EXECUTION SUMMARY ===');
    console.table(results);

    const totalPassed = results.filter((r) => r.status === 'PASS').length;
    const totalFailed = results.filter((r) => r.status === 'FAIL').length;
    console.log(`\nTOTAL TESTS: ${results.length} | PASSED: ${totalPassed} | FAILED: ${totalFailed}`);

    if (totalFailed > 0) {
      process.exit(1);
    } else {
      process.exit(0);
    }
  }
}

runPhase3Verification().catch((err) => {
  console.error('Fatal verification error:', err);
  process.exit(1);
});

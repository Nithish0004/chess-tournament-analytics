/**
 * Socket.IO Event Contracts for ChessTourn Online Chess Platform
 *
 * Defines strict event names, standardized payload specifications, and concurrency contracts.
 *
 * =========================================================================================
 * HARDENED MOVE SUBMISSION CONTRACT (CLIENT -> SERVER: 'game:move')
 * =========================================================================================
 * Payload Schema:
 * {
 *   roomId: string,                 // Unique room identifier (e.g. 'casual-abc1234' or 'tourn-game-14')
 *   matchId: number,                // Authoritative numeric match_id from online_match table
 *   expectedPly: number,            // 1-based sequential ply number the client expects to play (1, 2, 3...)
 *   requestId: string,              // Client-generated UUID or monotonic nonce for idempotency
 *   move: {
 *     from: string,                 // Origin square in algebraic notation, e.g. 'e2'
 *     to: string,                   // Destination square in algebraic notation, e.g. 'e4'
 *     promotion?: 'q'|'r'|'b'|'n'   // Optional pawn promotion piece code (defaults to 'q' if omitted)
 *   }
 * }
 *
 * Concurrency, Deduplication & Stale Move Protection Architecture:
 * 1. expectedPly Enforcement:
 *    - The server maintains the authoritative ply counter (history.length + 1).
 *    - If a client experienced latency or lost an incoming opponent move packet, its expectedPly
 *      will mismatch the server state (e.g. client attempts ply 12, but server is at ply 13).
 *    - The server immediately rejects the move with error code 'STALE_MOVE_REJECTED' without
 *      applying an illegal or out-of-order move to the chess engine.
 *
 * 2. requestId Idempotency:
 *    - If a client network blip occurs during move submission, the client or socket retry logic
 *      may retransmit the move with the same requestId.
 *    - The server records the last applied requestId. If a duplicate requestId arrives for the
 *      current state, the server returns the existing success acknowledgment without re-executing
 *      the ply on the engine or database.
 *
 * 3. Database uq_match_ply Constraint:
 *    - In addition to memory checks, MySQL enforces UNIQUE KEY uq_match_ply (match_id, ply_no)
 *      on the chess_move table.
 *    - Race conditions from concurrent requests are rejected at the storage engine level with
 *      transaction rollback, preventing duplicate move insertions.
 * =========================================================================================
 */

export const SOCKET_EVENTS = {
  // Client -> Server Events
  CLIENT: {
    ROOM_JOIN: 'room:join',
    ROOM_LEAVE: 'room:leave',
    PLAYER_SET_READY: 'player:set_ready',
    GAME_MOVE: 'game:move',
    GAME_OFFER_DRAW: 'game:offer_draw',
    GAME_RESPOND_DRAW: 'game:respond_draw',
    GAME_RESIGN: 'game:resign',
    GAME_SYNC_REQUEST: 'game:sync_request',
    SYSTEM_PING: 'system:ping',
  },

  // Server -> Client Events
  SERVER: {
    ROOM_UPDATED: 'room:updated',
    MATCH_STARTED: 'match:started',
    GAME_MOVE_MADE: 'game:move_made',
    GAME_CLOCK_SYNC: 'game:clock_sync',
    GAME_DRAW_OFFERED: 'game:draw_offered',
    MATCH_OVER: 'match:over',
    GAME_ERROR: 'game:error',
    AUTH_SUCCESS: 'auth:success',
    AUTH_ERROR: 'auth:error',
    SYSTEM_PONG: 'system:pong',
  },
};

// Flat aliases for convenience
export const CLIENT_EVENTS = SOCKET_EVENTS.CLIENT;
export const SERVER_EVENTS = SOCKET_EVENTS.SERVER;

export default SOCKET_EVENTS;

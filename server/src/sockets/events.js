/**
 * Socket.IO Event Contracts for ChessTourn Online Chess Platform
 * Defines strict event names and payload standards for real-time multiplayer gameplay.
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

// Flat aliases for direct convenience matching reference specification
export const CLIENT_EVENTS = SOCKET_EVENTS.CLIENT;
export const SERVER_EVENTS = SOCKET_EVENTS.SERVER;

export default SOCKET_EVENTS;

import { io } from 'socket.io-client';
import { SOCKET_EVENTS } from '../constants/chessEvents';

/**
 * Singleton Socket.IO Client Service for ChessTourn
 *
 * Manages authenticated WebSocket connectivity, lifecycle, reconnection,
 * and event dispatching for real-time multiplayer chess.
 */
class SocketService {
  constructor() {
    this.socket = null;
    this.url =
      (typeof window !== 'undefined' && window.__SOCKET_URL__) ||
      import.meta.env.VITE_SOCKET_URL ||
      import.meta.env.VITE_API_URL?.replace('/api', '') ||
      'http://localhost:5000';
    this.listeners = new Map(); // event -> Set of callbacks
    this.isConnecting = false;
  }

  /**
   * Get the active JWT token from storage
   */
  getToken() {
    if (typeof window === 'undefined') return null;
    return localStorage.getItem('chess_token') || sessionStorage.getItem('chess_token') || null;
  }

  /**
   * Connect or return existing active socket connection
   */
  connect(tokenOverride = null) {
    const token = tokenOverride || this.getToken();

    // If socket exists and connected, return it
    if (this.socket && this.socket.connected) {
      return this.socket;
    }

    // If socket exists but disconnected, update auth token and reconnect
    if (this.socket) {
      if (token) {
        this.socket.auth = { token };
      }
      this.socket.connect();
      return this.socket;
    }

    this.socket = io(this.url, {
      auth: { token: token || '' },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 20,
      reconnectionDelay: 500,
      reconnectionDelayMax: 5000,
      timeout: 10000,
    });

    this.socket.on('connect', () => {
      console.log('[SOCKET] Connected to ChessTourn server:', this.socket?.id);
      // Re-attach all registered listeners
      for (const [event, handlers] of this.listeners.entries()) {
        for (const handler of handlers) {
          this.socket.on(event, handler);
        }
      }
    });

    this.socket.on('connect_error', (err) => {
      console.warn('[SOCKET_CONNECT_ERROR]:', err.message);
    });

    this.socket.on('disconnect', (reason) => {
      console.log('[SOCKET] Disconnected:', reason);
    });

    return this.socket;
  }

  /**
   * Retrieve socket instance, establishing connection if not yet active
   */
  getSocket() {
    return this.connect();
  }

  /**
   * Register an event listener.
   * Maintains an in-memory set so listeners persist across reconnects.
   */
  on(event, handler) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event).add(handler);

    if (this.socket) {
      this.socket.on(event, handler);
    }
  }

  /**
   * Deregister an event listener.
   */
  off(event, handler) {
    const handlers = this.listeners.get(event);
    if (handlers) {
      handlers.delete(handler);
      if (handlers.size === 0) {
        this.listeners.delete(event);
      }
    }

    if (this.socket) {
      this.socket.off(event, handler);
    }
  }

  /**
   * Disconnect and clear socket session (e.g. on logout)
   */
  disconnect() {
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }
    this.listeners.clear();
  }

  /**
   * Reconnect with a fresh JWT token (e.g. after login/token refresh)
   */
  reconnectWithToken(token) {
    this.disconnect();
    return this.connect(token);
  }

  // =========================================================================
  // GAMEPLAY PROTOCOL CALLS
  // =========================================================================

  /**
   * Join an online room (casual or tournament)
   */
  joinRoom({ roomId, password = null }) {
    const socket = this.connect();
    return new Promise((resolve) => {
      socket.emit(
        SOCKET_EVENTS.CLIENT.ROOM_JOIN,
        { roomId, password },
        (res) => {
          resolve(res || { success: false, error: { message: 'Network timeout joining room' } });
        }
      );
    });
  }

  /**
   * Leave an online room
   */
  leaveRoom(roomId) {
    if (this.socket && this.socket.connected) {
      this.socket.emit(SOCKET_EVENTS.CLIENT.ROOM_LEAVE, { roomId });
    }
  }

  /**
   * Confirm readiness to begin the match
   */
  setReady(roomId) {
    const socket = this.connect();
    return new Promise((resolve) => {
      socket.emit(
        SOCKET_EVENTS.CLIENT.PLAYER_SET_READY,
        { roomId },
        (res) => {
          resolve(res || { success: false, error: { message: 'Network timeout setting ready' } });
        }
      );
    });
  }

  /**
   * Submit a chess move with idempotency and ordering
   */
  makeMove({ roomId, matchId, expectedPly, requestId, move }) {
    const socket = this.connect();
    return new Promise((resolve) => {
      socket.emit(
        SOCKET_EVENTS.CLIENT.GAME_MOVE,
        {
          roomId,
          matchId,
          expectedPly,
          requestId,
          move,
        },
        (res) => {
          resolve(res || { success: false, error: { message: 'Network timeout executing move' } });
        }
      );
    });
  }

  /**
   * Offer a draw to the opponent
   */
  offerDraw(roomId) {
    const socket = this.connect();
    return new Promise((resolve) => {
      socket.emit(SOCKET_EVENTS.CLIENT.GAME_OFFER_DRAW, { roomId }, (res) => {
        resolve(res || { success: false });
      });
    });
  }

  /**
   * Respond to an incoming draw offer
   */
  respondDraw(roomId, accept) {
    const socket = this.connect();
    return new Promise((resolve) => {
      socket.emit(
        SOCKET_EVENTS.CLIENT.GAME_RESPOND_DRAW,
        { roomId, accept: Boolean(accept) },
        (res) => {
          resolve(res || { success: false });
        }
      );
    });
  }

  /**
   * Resign the active match
   */
  resign(roomId) {
    const socket = this.connect();
    return new Promise((resolve) => {
      socket.emit(SOCKET_EVENTS.CLIENT.GAME_RESIGN, { roomId }, (res) => {
        resolve(res || { success: false });
      });
    });
  }

  /**
   * Request authoritative match state sync
   */
  requestSync(roomId) {
    if (this.socket && this.socket.connected) {
      return new Promise((resolve) => {
        this.socket.emit(
          SOCKET_EVENTS.CLIENT.GAME_SYNC_REQUEST,
          { roomId },
          (res) => {
            resolve(res || null);
          }
        );
      });
    }
    return Promise.resolve(null);
  }
}

export const socketService = new SocketService();
export default socketService;

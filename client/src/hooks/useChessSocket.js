import { useState, useEffect, useCallback, useRef } from 'react';
import { socketService } from '../services/socket';
import { SOCKET_EVENTS } from '../constants/chessEvents';
import { soundManager } from '../utils/chessSound';
import { useAuth } from '../context/AuthContext';

/**
 * Custom hook for real-time multiplayer chess room and socket integration.
 *
 * Handles room joining, authoritative state tracking, move dispatching with
 * idempotency and ordering, sound triggers, and clean lifecycle disposal.
 *
 * @param {string} roomId
 * @param {object} options
 * @param {string} [options.password] - Optional password for private casual rooms
 */
export function useChessSocket(roomId, options = {}) {
  const { user, token, logout } = useAuth();
  const password = options.password || null;

  const [connectionStatus, setConnectionStatus] = useState('connecting'); // 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'superseded' | 'auth_error'
  const [roomState, setRoomState] = useState(null);
  const [myColor, setMyColor] = useState(null); // 'w' | 'b' | null
  const [isOverseer, setIsOverseer] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);
  const [isSubmittingMove, setIsSubmittingMove] = useState(false);

  // References to preserve state across callbacks
  const inFlightRequestId = useRef(null);
  const lastSubmittedMove = useRef(null);
  const hasJoinedRef = useRef(false);

  // Determine player color based on room state and authenticated user
  const computePlayerColor = useCallback(
    (state) => {
      if (!state || !user) return null;
      const currentUserId = user.user_id || user.id;
      const currentPlayerId = user.player_id;

      if (state.whitePlayer && (state.whitePlayer.userId === currentUserId || (currentPlayerId && state.whitePlayer.playerId === currentPlayerId))) {
        return 'w';
      }
      if (state.blackPlayer && (state.blackPlayer.userId === currentUserId || (currentPlayerId && state.blackPlayer.playerId === currentPlayerId))) {
        return 'b';
      }
      return null;
    },
    [user]
  );

  // 1. Initial Room Join and Connection Setup
  useEffect(() => {
    if (!roomId || !token) {
      setConnectionStatus('disconnected');
      return;
    }

    let isMounted = true;
    const socket = socketService.connect(token);

    const handleConnect = async () => {
      if (!isMounted) return;
      setConnectionStatus('connected');
      console.log(`[USE_CHESS_SOCKET] Connected, joining room ${roomId}...`);

      const joinRes = await socketService.joinRoom({ roomId, password });
      if (!isMounted) return;

      if (joinRes.success) {
        hasJoinedRef.current = true;
        setRoomState(joinRes.roomState);
        setMyColor(joinRes.color || computePlayerColor(joinRes.roomState));
        setIsOverseer(Boolean(joinRes.isOverseer));
        setErrorMessage(null);
      } else {
        const errCode = joinRes.error?.code || joinRes.error;
        const errMsg = joinRes.error?.message || joinRes.error || 'Failed to join room';
        setErrorMessage(errMsg);

        if (errCode === 'PASSWORD_REQUIRED' || errCode === 'INVALID_ROOM_PASSWORD') {
          setConnectionStatus('password_required');
        } else if (errCode === 'ROOM_NOT_FOUND') {
          setConnectionStatus('not_found');
        } else if (errCode?.includes('UNAUTHORIZED')) {
          setConnectionStatus('unauthorized');
        } else {
          setConnectionStatus('error');
        }
      }
    };

    const handleDisconnect = (reason) => {
      if (!isMounted) return;
      console.log('[USE_CHESS_SOCKET] Socket disconnected:', reason);
      if (reason === 'io server disconnect') {
        setConnectionStatus('disconnected');
      } else {
        setConnectionStatus('reconnecting');
      }
    };

    const handleRoomUpdated = (payload) => {
      if (!isMounted || !payload?.roomState) return;
      setRoomState(payload.roomState);
      const color = computePlayerColor(payload.roomState);
      if (color) setMyColor(color);
    };

    const handleMatchStarted = (payload) => {
      if (!isMounted) return;
      soundManager.playVictory();
      setRoomState((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          status: 'IN_PROGRESS',
          fen: payload.fen,
          turn: 'w',
          clocks: payload.clocks,
          timeControl: payload.timeControl || prev.timeControl,
        };
      });
    };

    const handleMoveMade = (payload) => {
      if (!isMounted || !payload?.move) return;
      const { move, fen, turn, clocks, capturedWhite, capturedBlack } = payload;

      // Audio feedback based on move characteristics
      if (move.captured) {
        soundManager.playCapture();
      } else if (move.san === 'O-O' || move.san === 'O-O-O') {
        soundManager.playCastle();
      } else if (move.san?.includes('+')) {
        soundManager.playCheck();
      } else {
        soundManager.playMove();
      }

      setRoomState((prev) => {
        if (!prev) return prev;
        const updatedHistory = [...(prev.history || []), move];
        return {
          ...prev,
          fen,
          turn,
          clocks: clocks || prev.clocks,
          lastMove: { from: move.from, to: move.to, san: move.san },
          history: updatedHistory,
          capturedWhite: capturedWhite || prev.capturedWhite,
          capturedBlack: capturedBlack || prev.capturedBlack,
        };
      });

      // Clear in-flight flags
      setIsSubmittingMove(false);
      inFlightRequestId.current = null;
    };

    const handleDrawOffered = (payload) => {
      if (!isMounted) return;
      soundManager.playCheck();
      setRoomState((prev) => {
        if (!prev) return prev;
        return { ...prev, drawOfferedBy: payload.offeredByPlayerId };
      });
    };

    const handleMatchOver = (payload) => {
      if (!isMounted) return;
      const outcome = payload.outcome; // 'WHITE' | 'BLACK' | 'DRAW'

      // Audio feedback
      if (outcome === 'DRAW') {
        soundManager.playDraw();
      } else if (
        (outcome === 'WHITE' && myColor === 'w') ||
        (outcome === 'BLACK' && myColor === 'b')
      ) {
        soundManager.playVictory();
      } else {
        soundManager.playDefeat();
      }

      setRoomState((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          status: 'COMPLETED',
          result: payload.result,
        };
      });
    };

    const handleGameError = (err) => {
      if (!isMounted) return;
      const code = err.code || 'GAME_ERROR';
      const msg = err.message || 'An unexpected error occurred';
      console.warn(`[USE_CHESS_SOCKET_ERROR] [${code}]:`, msg);
      setErrorMessage(msg);
      setIsSubmittingMove(false);

      if (code === 'SESSION_SUPERSEDED') {
        setConnectionStatus('superseded');
      } else if (code === 'SESSION_EXPIRED' || code.startsWith('ACCOUNT_')) {
        setConnectionStatus('auth_error');
        logout();
      } else if (code === 'STALE_MOVE_REJECTED') {
        // Request authoritative sync immediately to resolve board drift
        socketService.requestSync(roomId).then((res) => {
          if (res?.roomState && isMounted) {
            setRoomState(res.roomState);
          }
        });
      }
    };

    // Register listeners
    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on(SOCKET_EVENTS.SERVER.ROOM_UPDATED, handleRoomUpdated);
    socket.on(SOCKET_EVENTS.SERVER.MATCH_STARTED, handleMatchStarted);
    socket.on(SOCKET_EVENTS.SERVER.GAME_MOVE_MADE, handleMoveMade);
    socket.on(SOCKET_EVENTS.SERVER.GAME_DRAW_OFFERED, handleDrawOffered);
    socket.on(SOCKET_EVENTS.SERVER.MATCH_OVER, handleMatchOver);
    socket.on(SOCKET_EVENTS.SERVER.GAME_ERROR, handleGameError);

    // If socket is already connected at mount time, invoke handleConnect
    if (socket.connected) {
      handleConnect();
    }

    return () => {
      isMounted = false;
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off(SOCKET_EVENTS.SERVER.ROOM_UPDATED, handleRoomUpdated);
      socket.off(SOCKET_EVENTS.SERVER.MATCH_STARTED, handleMatchStarted);
      socket.off(SOCKET_EVENTS.SERVER.GAME_MOVE_MADE, handleMoveMade);
      socket.off(SOCKET_EVENTS.SERVER.GAME_DRAW_OFFERED, handleDrawOffered);
      socket.off(SOCKET_EVENTS.SERVER.MATCH_OVER, handleMatchOver);
      socket.off(SOCKET_EVENTS.SERVER.GAME_ERROR, handleGameError);

      if (hasJoinedRef.current) {
        socketService.leaveRoom(roomId);
        hasJoinedRef.current = false;
      }
    };
  }, [roomId, token, password, computePlayerColor, logout]);

  // =========================================================================
  // ACTIONS
  // =========================================================================

  /**
   * Confirm readiness to start the match
   */
  const confirmReady = useCallback(async () => {
    soundManager.playClick();
    const res = await socketService.setReady(roomId);
    if (!res.success) {
      setErrorMessage(res.error?.message || 'Failed to confirm readiness');
    }
  }, [roomId]);

  /**
   * Submit an authoritative move
   */
  const sendMove = useCallback(
    async (move) => {
      if (!roomState || roomState.status !== 'IN_PROGRESS' || isSubmittingMove) {
        return { success: false, error: 'Cannot move right now' };
      }

      if (myColor && roomState.turn !== myColor) {
        return { success: false, error: 'It is not your turn to move' };
      }

      setIsSubmittingMove(true);
      const expectedPly = (roomState.history?.length || 0) + 1;
      const requestId = `req_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
      inFlightRequestId.current = requestId;
      lastSubmittedMove.current = move;

      const res = await socketService.makeMove({
        roomId,
        matchId: roomState.matchId,
        expectedPly,
        requestId,
        move: {
          from: move.from,
          to: move.to,
          promotion: move.promotion || 'q',
        },
      });

      if (!res.success) {
        setIsSubmittingMove(false);
        const errMsg = res.error?.message || res.error || 'Move was rejected by the server';
        setErrorMessage(errMsg);
        return { success: false, error: errMsg };
      }

      return { success: true };
    },
    [roomId, roomState, myColor, isSubmittingMove]
  );

  /**
   * Offer a draw
   */
  const offerDraw = useCallback(async () => {
    soundManager.playClick();
    const res = await socketService.offerDraw(roomId);
    if (res.success) {
      setRoomState((prev) => (prev ? { ...prev, drawOfferedBy: user?.player_id } : prev));
    }
    return res;
  }, [roomId, user]);

  /**
   * Respond to incoming draw offer
   */
  const respondDraw = useCallback(
    async (accept) => {
      soundManager.playClick();
      const res = await socketService.respondDraw(roomId, accept);
      setRoomState((prev) => (prev ? { ...prev, drawOfferedBy: null } : prev));
      return res;
    },
    [roomId]
  );

  /**
   * Resign the match
   */
  const resign = useCallback(async () => {
    soundManager.playClick();
    return await socketService.resign(roomId);
  }, [roomId]);

  /**
   * Request manual resynchronization from server
   */
  const resync = useCallback(async () => {
    const res = await socketService.requestSync(roomId);
    if (res?.roomState) {
      setRoomState(res.roomState);
      const color = computePlayerColor(res.roomState);
      if (color) setMyColor(color);
    }
  }, [roomId, computePlayerColor]);

  const clearError = useCallback(() => {
    setErrorMessage(null);
  }, []);

  return {
    connectionStatus,
    roomState,
    myColor,
    isOverseer,
    isMyTurn: Boolean(roomState && myColor && roomState.turn === myColor && roomState.status === 'IN_PROGRESS'),
    errorMessage,
    isSubmittingMove,
    confirmReady,
    sendMove,
    offerDraw,
    respondDraw,
    resign,
    resync,
    clearError,
  };
}

export default useChessSocket;

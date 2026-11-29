import React, { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  Lock,
  Loader2,
  ShieldAlert,
  ArrowLeft,
  KeyRound,
  AlertCircle,
  Layers,
} from 'lucide-react';
import { useChessSocket } from '../hooks/useChessSocket';
import { GameScreen } from '../components/chess/GameScreen';
import { WaitingScreen } from '../components/chess/WaitingScreen';
import { ReadyConfirmation } from '../components/chess/ReadyConfirmation';
import { WalkoverScreen } from '../components/chess/WalkoverScreen';

/**
 * Online Match Room View Controller
 *
 * Route: /play/:roomId
 * Manages the full lifecycle of casual and official tournament games,
 * including password challenge, waiting, readiness, live game, and walkover screens.
 */
export const OnlineMatchRoom = () => {
  const { roomId } = useParams();
  const navigate = useNavigate();

  const [passwordInput, setPasswordInput] = useState('');
  const [submittedPassword, setSubmittedPassword] = useState(null);
  const [passwordError, setPasswordError] = useState(null);

  const {
    connectionStatus,
    roomState,
    myColor,
    isOverseer,
    errorMessage,
    sendMove,
    confirmReady,
    offerDraw,
    respondDraw,
    resign,
    resync,
  } = useChessSocket(roomId, { password: submittedPassword });

  const handlePasswordSubmit = (e) => {
    e.preventDefault();
    if (!passwordInput.trim()) {
      setPasswordError('Password is required to enter this private match');
      return;
    }
    setPasswordError(null);
    setSubmittedPassword(passwordInput.trim());
  };

  const handleReturnToDashboard = () => {
    if (roomState?.roomType === 'TOURNAMENT') {
      navigate('/tournaments');
    } else {
      navigate('/play');
    }
  };

  // 1. Password Challenge Modal (Casual password-protected rooms)
  if (connectionStatus === 'password_required') {
    return (
      <div className="flex-1 flex items-center justify-center p-4 min-h-[60vh]">
        <div className="p-8 sm:p-10 rounded-2xl max-w-md w-full border border-[#E8C27A]/30 bg-[#161617] text-center shadow-2xl relative">
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-48 h-20 bg-[#E8C27A]/10 blur-2xl pointer-events-none" />

          <div className="mx-auto w-14 h-14 rounded-full flex items-center justify-center bg-[#1C1C1E] border border-[#E8C27A]/40 mb-4 text-[#E8C27A]">
            <Lock className="w-7 h-7 text-[#E8C27A]" />
          </div>

          <h2 className="font-condensed text-2xl sm:text-3xl font-extrabold tracking-wider text-[#FAF7F2] uppercase mb-1">
            Private Match Entry
          </h2>
          <p className="text-xs text-[#A1A1AA] mb-6">
            Room <strong className="text-[#E8C27A]">#{roomId}</strong> is password protected. Enter the password set by the host to join.
          </p>

          <form onSubmit={handlePasswordSubmit} className="space-y-4">
            <div>
              <div className="relative">
                <input
                  type="password"
                  placeholder="Enter match password..."
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  className="w-full py-3 px-4 pl-10 rounded-xl bg-[#131314] border border-[#262628] focus:border-[#E8C27A] focus:outline-hidden text-sm text-[#FAF7F2] placeholder-[#71717A] transition-colors"
                  autoFocus
                />
                <KeyRound className="w-4 h-4 text-[#71717A] absolute left-3.5 top-3.5" />
              </div>
              {(passwordError || errorMessage) && (
                <p className="text-xs text-rose-400 mt-2 text-left flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5" />
                  {passwordError || errorMessage}
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                type="button"
                onClick={handleReturnToDashboard}
                className="py-2.5 px-4 rounded-xl bg-[#1C1C1E] border border-[#262628] hover:border-[#E8C27A] text-[#FAF7F2] font-condensed tracking-wider uppercase text-xs transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn-gold py-2.5 px-4 rounded-xl font-condensed tracking-wider uppercase text-xs font-bold transition-all shadow-lg cursor-pointer"
              >
                Enter Match
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  // 2. Room Not Found Error
  if (connectionStatus === 'not_found') {
    return (
      <div className="flex-1 flex items-center justify-center p-4 min-h-[60vh]">
        <div className="p-8 sm:p-10 rounded-2xl max-w-md w-full border border-[#262628] bg-[#161617] text-center shadow-2xl">
          <div className="mx-auto w-14 h-14 rounded-full flex items-center justify-center bg-[#1C1C1E] border border-[#262628] mb-4 text-[#A1A1AA]">
            <AlertCircle className="w-7 h-7 text-amber-400" />
          </div>
          <h2 className="font-condensed text-2xl font-bold tracking-wider text-[#FAF7F2] uppercase mb-2">
            Match Room Not Found
          </h2>
          <p className="text-xs text-[#A1A1AA] mb-6">
            Room #{roomId} does not exist or has expired. Please verify the link or return to the tournament dashboard.
          </p>
          <button
            type="button"
            onClick={handleReturnToDashboard}
            className="btn-gold w-full py-3 px-6 rounded-xl font-condensed tracking-wider uppercase text-xs font-bold transition-all shadow-lg cursor-pointer"
          >
            Return to Tournaments
          </button>
        </div>
      </div>
    );
  }

  // 3. Unauthorized Tournament Participant Error
  if (connectionStatus === 'unauthorized') {
    return (
      <div className="flex-1 flex items-center justify-center p-4 min-h-[60vh]">
        <div className="p-8 sm:p-10 rounded-2xl max-w-md w-full border border-rose-500/30 bg-[#161617] text-center shadow-2xl">
          <div className="mx-auto w-14 h-14 rounded-full flex items-center justify-center bg-rose-950/40 border border-rose-500/40 mb-4 text-rose-400">
            <ShieldAlert className="w-7 h-7 text-rose-400" />
          </div>
          <h2 className="font-condensed text-2xl font-bold tracking-wider text-[#FAF7F2] uppercase mb-2">
            Private Tournament Match
          </h2>
          <p className="text-xs text-[#A1A1AA] mb-6">
            You are not an assigned player for this official tournament fixture. Only the paired competitors and tournament arbiters may enter.
          </p>
          <button
            type="button"
            onClick={handleReturnToDashboard}
            className="btn-gold w-full py-3 px-6 rounded-xl font-condensed tracking-wider uppercase text-xs font-bold transition-all shadow-lg cursor-pointer"
          >
            Return to Dashboard
          </button>
        </div>
      </div>
    );
  }

  // 4. Session Superseded (Multi-tab conflict)
  if (connectionStatus === 'superseded') {
    return (
      <div className="flex-1 flex items-center justify-center p-4 min-h-[60vh]">
        <div className="p-8 sm:p-10 rounded-2xl max-w-md w-full border border-[#E8C27A]/30 bg-[#161617] text-center shadow-2xl">
          <div className="mx-auto w-14 h-14 rounded-full flex items-center justify-center bg-[#1C1C1E] border border-[#E8C27A]/40 mb-4 text-[#E8C27A]">
            <Layers className="w-7 h-7 text-[#E8C27A]" />
          </div>
          <h2 className="font-condensed text-2xl font-bold tracking-wider text-[#FAF7F2] uppercase mb-2">
            Session Superseded
          </h2>
          <p className="text-xs text-[#A1A1AA] mb-6">
            Your seat was re-opened from another tab or device. Control has been transferred to your active session.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="btn-gold w-full py-3 px-6 rounded-xl font-condensed tracking-wider uppercase text-xs font-bold transition-all shadow-lg cursor-pointer"
          >
            Re-take Control Here
          </button>
        </div>
      </div>
    );
  }

  // 5. Connecting Spinner
  if (!roomState || connectionStatus === 'connecting') {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 min-h-[60vh] text-center">
        <Loader2 className="w-10 h-10 animate-spin text-[#E8C27A] mb-4" />
        <h3 className="font-condensed text-xl font-bold text-[#FAF7F2] tracking-wider uppercase mb-1">
          Connecting to Arena
        </h3>
        <p className="text-xs text-[#71717A] font-mono">
          Authenticating with server for Room #{roomId}...
        </p>
      </div>
    );
  }

  // 6. Walkover Screen: If match concluded by Walkover before active play
  if (
    roomState.status === 'COMPLETED' &&
    roomState.result?.reason === 'WALKOVER' &&
    roomState.history?.length === 0
  ) {
    const isWinner =
      !isOverseer &&
      ((roomState.result.winner === 'white' && myColor === 'w') ||
        (roomState.result.winner === 'black' && myColor === 'b'));

    const winnerName =
      roomState.result.winner === 'white'
        ? roomState.whitePlayer?.name
        : roomState.blackPlayer?.name;

    return (
      <WalkoverScreen
        roomId={roomId}
        playerName={winnerName || 'Winner'}
        isWinner={isWinner}
        isOverseer={isOverseer}
        message={roomState.result.message}
        onReturnToEntry={handleReturnToDashboard}
      />
    );
  }

  // 7. Waiting Screen: One player present, waiting for opponent
  if (roomState.status === 'WAITING') {
    const presentPlayer = roomState.whitePlayer || roomState.blackPlayer;
    return (
      <WaitingScreen
        roomId={roomId}
        roomType={roomState.roomType}
        player={presentPlayer}
        waitingDeadline={roomState.waitingDeadline}
        timeControl={roomState.timeControl}
        onCancel={handleReturnToDashboard}
      />
    );
  }

  // 8. Ready Confirmation Screen: Both players seated, confirming readiness
  if (roomState.status === 'READY') {
    return (
      <ReadyConfirmation
        roomId={roomId}
        whitePlayer={roomState.whitePlayer}
        blackPlayer={roomState.blackPlayer}
        myColor={myColor}
        timeControl={roomState.timeControl}
        isOverseer={isOverseer}
        onConfirmReady={confirmReady}
      />
    );
  }

  // 9. Active Game Screen (IN_PROGRESS or COMPLETED with move history)
  return (
    <GameScreen
      roomState={roomState}
      myColor={myColor}
      isOverseer={isOverseer}
      onMove={sendMove}
      onOfferDraw={offerDraw}
      onRespondDraw={respondDraw}
      onResign={resign}
      onResync={resync}
      onExit={handleReturnToDashboard}
    />
  );
};

export default OnlineMatchRoom;

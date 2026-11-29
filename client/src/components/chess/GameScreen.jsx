import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Volume2,
  VolumeX,
  Flag,
  Handshake,
  RotateCw,
  RefreshCw,
  Shield,
  Wifi,
  WifiOff,
  User,
  Info,
  Check,
  X,
} from 'lucide-react';
import { Chessboard } from './Chessboard';
import { ChessClock } from './ChessClock';
import { ChessPiece } from './ChessPiece';
import { GameOverModal } from './GameOverModal';
import { soundManager } from '../../utils/chessSound';

/**
 * Live Multiplayer Chess Gameplay Screen
 *
 * @param {object} props
 * @param {object} props.roomState - Authoritative room state from server
 * @param {'w'|'b'|null} props.myColor - Assigned color of authenticated player
 * @param {boolean} props.isOverseer - Whether authenticated user is a read-only arbiter/admin
 * @param {(move: { from: string, to: string, promotion?: string }) => void} props.onMove - Move callback
 * @param {() => void} props.onOfferDraw - Offer draw callback
 * @param {(accept: boolean) => void} props.onRespondDraw - Respond draw callback
 * @param {() => void} props.onResign - Resign callback
 * @param {() => void} props.onResync - Resync callback
 * @param {() => void} props.onExit - Exit callback
 */
export const GameScreen = ({
  roomState,
  myColor = 'w',
  isOverseer = false,
  onMove,
  onOfferDraw,
  onRespondDraw,
  onResign,
  onResync,
  onExit,
}) => {
  const [boardOrientation, setBoardOrientation] = useState(myColor || 'w');
  const [isMuted, setIsMuted] = useState(() => soundManager.getIsMuted());
  const [showResignConfirm, setShowResignConfirm] = useState(false);
  const moveHistoryEndRef = useRef(null);

  // Sync board orientation if myColor changes
  useEffect(() => {
    if (myColor) {
      setBoardOrientation(myColor);
    }
  }, [myColor]);

  // Auto-scroll move history to bottom when new plies arrive
  useEffect(() => {
    moveHistoryEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [roomState?.history]);

  const toggleSound = () => {
    const muted = soundManager.toggleMute();
    setIsMuted(muted);
  };

  const flipBoard = () => {
    soundManager.playClick();
    setBoardOrientation((prev) => (prev === 'w' ? 'b' : 'w'));
  };

  // Group linear move history into pairs: [{ round: 1, white: 'e4', black: 'e5' }]
  const movePairs = useMemo(() => {
    if (!roomState?.history) return [];
    const pairs = [];
    for (let i = 0; i < roomState.history.length; i += 2) {
      pairs.push({
        moveNumber: Math.floor(i / 2) + 1,
        white: roomState.history[i]?.san || '',
        black: roomState.history[i + 1]?.san || '',
      });
    }
    return pairs;
  }, [roomState?.history]);

  // Top player (Opponent) and Bottom player (Self) based on board orientation
  const isOrientationWhite = boardOrientation === 'w';
  const topPlayer = isOrientationWhite ? roomState.blackPlayer : roomState.whitePlayer;
  const bottomPlayer = isOrientationWhite ? roomState.whitePlayer : roomState.blackPlayer;
  const topColor = isOrientationWhite ? 'b' : 'w';
  const bottomColor = isOrientationWhite ? 'w' : 'b';

  const isMatchActive = roomState.status === 'IN_PROGRESS';
  const isTournament = roomState.roomType === 'TOURNAMENT';

  // Check if opponent offered a draw
  const myPlayerId = myColor === 'w' ? roomState.whitePlayer?.playerId : roomState.blackPlayer?.playerId;
  const isDrawOfferedToMe =
    Boolean(roomState.drawOfferedBy) &&
    Number(roomState.drawOfferedBy) !== Number(myPlayerId);

  return (
    <div className="flex flex-col lg:flex-row gap-4 sm:gap-6 items-start justify-center max-w-7xl mx-auto w-full select-none">
      {/* =====================================================================
          LEFT / CENTER: CHESSBOARD & PLAYER BANNERS
          ===================================================================== */}
      <div className="flex flex-col items-center w-full lg:w-auto">
        {/* OVERSEER BANNER */}
        {isOverseer && (
          <div className="w-full mb-3 px-4 py-2.5 rounded-xl bg-[#1C1C1E] border border-[#E8C27A]/40 flex items-center justify-between text-xs text-[#E8C27A] font-condensed uppercase tracking-wider">
            <span className="flex items-center gap-2 font-bold">
              <Shield className="w-4 h-4 text-[#E8C27A]" />
              Official Tournament Arbiter View (Read-Only Oversight)
            </span>
            <span className="text-[11px] text-[#A1A1AA]">Controls Disabled</span>
          </div>
        )}

        {/* RESTORED ORIGINAL DRAW OFFER NOTIFICATION BANNER (NON-BLOCKING) */}
        {!isOverseer && isDrawOfferedToMe && (
          <div className="w-full max-w-[540px] mb-2 px-4 py-2.5 rounded-xl bg-[#1C1C1E] border border-[#E8C27A]/50 flex items-center justify-between text-xs animate-slide-down shadow-lg">
            <div className="flex items-center gap-2 text-[#E8C27A] font-medium font-condensed uppercase tracking-wider">
              <Handshake className="w-4 h-4 text-[#E8C27A]" />
              <span>{topPlayer?.name || 'Opponent'} has offered a draw. Accept?</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onRespondDraw(true)}
                className="flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/30 transition-colors cursor-pointer font-bold font-condensed uppercase tracking-wider text-xs"
              >
                <Check className="w-3.5 h-3.5" /> Accept
              </button>
              <button
                type="button"
                onClick={() => onRespondDraw(false)}
                className="flex items-center gap-1 px-3 py-1 rounded-lg bg-rose-500/20 text-rose-300 border border-rose-500/40 hover:bg-rose-500/30 transition-colors cursor-pointer font-condensed uppercase tracking-wider text-xs"
              >
                <X className="w-3.5 h-3.5" /> Decline
              </button>
            </div>
          </div>
        )}

        {/* TOP PLAYER BAR (Opponent in normal view) */}
        <div className="w-full max-w-[540px] flex items-center justify-between px-3 py-2 sm:px-4 sm:py-2.5 rounded-xl bg-[#161617] border border-[#262628] mb-2 shadow-md">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="relative">
              <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-full border border-[#E8C27A]/30 bg-[#1C1C1E] flex items-center justify-center font-bold text-sm text-[#FAF7F2]">
                {topPlayer?.name?.charAt(0)?.toUpperCase() || <User className="w-5 h-5 text-[#A1A1AA]" />}
              </div>
              <span
                className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-[#161617] ${
                  topPlayer?.connected ? 'bg-emerald-400' : 'bg-rose-500'
                }`}
                title={topPlayer?.connected ? 'Online' : 'Disconnected'}
              />
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-xs sm:text-sm text-[#FAF7F2] truncate max-w-[130px] sm:max-w-[200px]">
                  {topPlayer?.name || 'Waiting for player...'}
                </span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#1C1C1E] border border-[#262628] text-[#E8C27A] font-bold font-mono">
                  {topColor === 'w' ? 'WHITE' : 'BLACK'}
                </span>
              </div>
              <div className="text-[11px] text-[#A1A1AA] flex items-center gap-2">
                <span>Rating: {topPlayer?.rating || 1500}</span>
                {!topPlayer?.connected && (
                  <span className="text-rose-400 font-medium flex items-center gap-0.5">
                    <WifiOff className="w-3 h-3" /> Disconnected
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Top Clock */}
          <ChessClock
            remainingMs={topColor === 'w' ? roomState.clocks.whiteRemainingMs : roomState.clocks.blackRemainingMs}
            isActive={roomState.clocks.activeColor === topColor && isMatchActive}
            isMatchActive={isMatchActive}
            color={topColor}
          />
        </div>

        {/* MAIN CHESSBOARD */}
        <Chessboard
          fen={roomState.fen}
          orientation={boardOrientation}
          myColor={myColor || 'w'}
          interactive={isMatchActive && !isOverseer && roomState.turn === myColor}
          lastMove={roomState.lastMove}
          onMove={onMove}
        />

        {/* BOTTOM PLAYER BAR (You in normal view) */}
        <div className="w-full max-w-[540px] flex items-center justify-between px-3 py-2 sm:px-4 sm:py-2.5 rounded-xl bg-[#161617] border border-[#262628] mt-2 shadow-md">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="relative">
              <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-full border border-[#E8C27A] bg-[#1C1C1E] flex items-center justify-center font-bold text-sm text-[#E8C27A]">
                {bottomPlayer?.name?.charAt(0)?.toUpperCase() || <User className="w-5 h-5 text-[#E8C27A]" />}
              </div>
              <span
                className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-[#161617] ${
                  bottomPlayer?.connected ? 'bg-emerald-400' : 'bg-rose-500'
                }`}
                title={bottomPlayer?.connected ? 'Online' : 'Disconnected'}
              />
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-xs sm:text-sm text-[#FAF7F2] truncate max-w-[130px] sm:max-w-[200px]">
                  {bottomPlayer?.name || 'You'}
                  {bottomColor === myColor && (
                    <span className="ml-1 text-[10px] text-[#E8C27A] font-bold">(You)</span>
                  )}
                </span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#1C1C1E] border border-[#262628] text-[#E8C27A] font-bold font-mono">
                  {bottomColor === 'w' ? 'WHITE' : 'BLACK'}
                </span>
              </div>
              <div className="text-[11px] text-[#A1A1AA] flex items-center gap-2">
                <span>Rating: {bottomPlayer?.rating || 1500}</span>
                {roomState.turn === bottomColor && isMatchActive && (
                  <span className="text-emerald-400 font-bold flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" /> Your Turn
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Bottom Clock */}
          <ChessClock
            remainingMs={bottomColor === 'w' ? roomState.clocks.whiteRemainingMs : roomState.clocks.blackRemainingMs}
            isActive={roomState.clocks.activeColor === bottomColor && isMatchActive}
            isMatchActive={isMatchActive}
            color={bottomColor}
          />
        </div>
      </div>

      {/* =====================================================================
          RIGHT PANEL: MATCH INFO, MOVE HISTORY & CONTROLS
          ===================================================================== */}
      <div className="flex flex-col w-full lg:w-80 gap-3">
        {/* Match Header Badge */}
        <div className="p-4 rounded-2xl bg-[#161617] border border-[#262628] shadow-md">
          <div className="flex items-center justify-between mb-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#1C1C1E] border border-[#E8C27A]/30 text-[11px] font-bold text-[#E8C27A] uppercase font-condensed tracking-wider">
              {isTournament ? 'Official Tournament' : 'Casual Friendly'}
            </span>
            <span className="text-xs font-mono text-[#A1A1AA]">
              {roomState.timeControl?.name || `${Math.floor((roomState.timeControl?.initialSeconds || 600) / 60)}+${roomState.timeControl?.incrementSeconds || 0}`}
            </span>
          </div>

          <div className="flex items-center justify-between text-xs text-[#71717A] pt-2 border-t border-[#262628]">
            <span className="font-mono">ROOM #{roomState.roomId}</span>
            <span className="flex items-center gap-1 text-emerald-400">
              <Wifi className="w-3 h-3" /> Live
            </span>
          </div>
        </div>

        {/* Captured Pieces Trays */}
        <div className="p-3 rounded-2xl bg-[#161617] border border-[#262628] flex flex-col gap-2 shadow-md">
          <div className="flex items-center justify-between text-[11px] text-[#A1A1AA]">
            <span>Captured by White:</span>
            <div className="flex items-center gap-0.5 flex-wrap max-w-[170px] min-h-[20px]">
              {roomState.capturedWhite?.map((p, idx) => (
                <div key={`cw-${idx}`} className="w-4 h-4 flex items-center justify-center">
                  <ChessPiece type={p} color="b" size={16} />
                </div>
              ))}
            </div>
          </div>
          <div className="flex items-center justify-between text-[11px] text-[#A1A1AA] pt-1.5 border-t border-[#262628]">
            <span>Captured by Black:</span>
            <div className="flex items-center gap-0.5 flex-wrap max-w-[170px] min-h-[20px]">
              {roomState.capturedBlack?.map((p, idx) => (
                <div key={`cb-${idx}`} className="w-4 h-4 flex items-center justify-center">
                  <ChessPiece type={p} color="w" size={16} />
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Move History Table */}
        <div className="flex-1 p-4 rounded-2xl bg-[#161617] border border-[#262628] shadow-md flex flex-col min-h-[220px] max-h-[340px]">
          <div className="flex items-center justify-between text-xs font-bold text-[#E8C27A] uppercase font-condensed tracking-wider pb-2 border-b border-[#262628]">
            <span>Move History</span>
            <span className="text-[#71717A] font-mono text-[10px]">
              {roomState.history?.length || 0} plies
            </span>
          </div>

          <div className="flex-1 overflow-y-auto pr-1 mt-2 space-y-1 font-mono text-xs select-text">
            {movePairs.length === 0 ? (
              <div className="py-8 text-center text-[#71717A] text-xs">
                No moves played yet.
              </div>
            ) : (
              movePairs.map((pair) => (
                <div
                  key={`move-${pair.moveNumber}`}
                  className="grid grid-cols-5 py-1 px-2 rounded hover:bg-[#1C1C1E] transition-colors"
                >
                  <span className="col-span-1 text-[#71717A]">{pair.moveNumber}.</span>
                  <span className="col-span-2 text-[#FAF7F2] font-semibold">{pair.white}</span>
                  <span className="col-span-2 text-[#E8C27A]">{pair.black}</span>
                </div>
              ))
            )}
            <div ref={moveHistoryEndRef} />
          </div>
        </div>

        {/* Action Controls */}
        <div className="grid grid-cols-2 gap-2">
          {/* Flip Board Button */}
          <button
            type="button"
            onClick={flipBoard}
            className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-[#161617] border border-[#262628] hover:border-[#E8C27A] text-[#FAF7F2] text-xs font-condensed uppercase tracking-wider transition-colors cursor-pointer"
            title="Flip Board View"
          >
            <RotateCw className="w-3.5 h-3.5 text-[#E8C27A]" />
            Flip Board
          </button>

          {/* Sound Toggle Button */}
          <button
            type="button"
            onClick={toggleSound}
            className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-[#161617] border border-[#262628] hover:border-[#E8C27A] text-[#FAF7F2] text-xs font-condensed uppercase tracking-wider transition-colors cursor-pointer"
            title={isMuted ? 'Unmute Sound' : 'Mute Sound'}
          >
            {isMuted ? <VolumeX className="w-3.5 h-3.5 text-rose-400" /> : <Volume2 className="w-3.5 h-3.5 text-[#E8C27A]" />}
            {isMuted ? 'Muted' : 'Sound On'}
          </button>

          {/* Offer Draw Button (Disabled in Overseer mode) */}
          {!isOverseer && (
            <button
              type="button"
              disabled={!isMatchActive || Boolean(roomState.drawOfferedBy)}
              onClick={onOfferDraw}
              className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border text-xs font-condensed uppercase tracking-wider transition-colors ${
                !isMatchActive || Boolean(roomState.drawOfferedBy)
                  ? 'bg-[#131314] border-[#202022] text-[#52525B] cursor-not-allowed'
                  : 'bg-[#161617] border-[#262628] hover:border-[#E8C27A] text-[#FAF7F2] cursor-pointer'
              }`}
            >
              <Handshake className="w-3.5 h-3.5 text-[#E8C27A]" />
              {roomState.drawOfferedBy === myPlayerId ? 'Draw Offered' : 'Offer Draw'}
            </button>
          )}

          {/* Original Inline Resignation Confirmation */}
          {!isOverseer &&
            (showResignConfirm ? (
              <div className="col-span-1 p-1.5 sm:p-2 rounded-xl bg-rose-950/40 border border-rose-500/40 flex flex-col justify-between gap-1 animate-slide-down">
                <div className="text-[10px] sm:text-[11px] text-rose-200 text-center font-semibold font-condensed uppercase tracking-wider">
                  Confirm Resign?
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setShowResignConfirm(false);
                      onResign();
                    }}
                    className="flex-1 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold cursor-pointer font-condensed uppercase tracking-wider transition-colors"
                  >
                    Resign
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowResignConfirm(false)}
                    className="flex-1 py-1 rounded-lg bg-[#1C1C1E] border border-[#2E2E30] hover:bg-[#28282A] text-[#FAF7F2] text-[10px] cursor-pointer font-condensed uppercase tracking-wider transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={!isMatchActive}
                onClick={() => setShowResignConfirm(true)}
                className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border text-xs font-condensed uppercase tracking-wider transition-colors ${
                  !isMatchActive
                    ? 'bg-[#131314] border-[#202022] text-[#52525B] cursor-not-allowed'
                    : 'bg-[#161617] border-[#262628] hover:border-rose-500 hover:text-rose-400 text-[#FAF7F2] cursor-pointer'
                }`}
              >
                <Flag className="w-3.5 h-3.5 text-rose-400" />
                Resign
              </button>
            ))}
        </div>

        {/* Resync Utility Link */}
        <div className="text-center pt-1">
          <button
            type="button"
            onClick={onResync}
            className="inline-flex items-center gap-1 text-[11px] text-[#71717A] hover:text-[#E8C27A] transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" /> Re-sync match state
          </button>
        </div>
      </div>

      {/* =====================================================================
          DIALOGS & MODALS
          ===================================================================== */}
      {/* Game Over Modal */}
      {roomState.status === 'COMPLETED' && roomState.result && (
        <GameOverModal
          result={roomState.result}
          myColor={myColor}
          isOverseer={isOverseer}
          roomType={roomState.roomType}
          totalMoves={roomState.history?.length || 0}
          onReturnToEntry={onExit}
        />
      )}
    </div>
  );
};

export default GameScreen;

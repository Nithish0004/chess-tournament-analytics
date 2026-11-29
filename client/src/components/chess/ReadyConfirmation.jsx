import React from 'react';
import { CheckCircle2, Loader2, Play } from 'lucide-react';
import { ChessPiece } from './ChessPiece';
import { soundManager } from '../../utils/chessSound';

/**
 * Pre-Match Ready Confirmation View
 *
 * @param {object} props
 * @param {string} props.roomId
 * @param {object} [props.whitePlayer]
 * @param {object} [props.blackPlayer]
 * @param {'w'|'b'|null} props.myColor
 * @param {object} [props.timeControl]
 * @param {boolean} props.isOverseer
 * @param {() => void} props.onConfirmReady
 */
export const ReadyConfirmation = ({
  roomId,
  whitePlayer,
  blackPlayer,
  myColor,
  timeControl = { name: '10+5' },
  isOverseer = false,
  onConfirmReady,
}) => {
  const isMeReady =
    myColor === 'w' ? Boolean(whitePlayer?.isReady) : Boolean(blackPlayer?.isReady);

  const handleReadyClick = () => {
    if (!isMeReady && !isOverseer) {
      soundManager.playClick();
      onConfirmReady();
    }
  };

  return (
    <div className="flex-1 flex items-center justify-center p-4">
      <div className="p-6 sm:p-10 rounded-2xl max-w-2xl w-full border border-[#E8C27A]/25 bg-[#161617] text-center shadow-2xl relative">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-80 h-36 bg-[#E8C27A]/10 blur-3xl pointer-events-none" />

        {/* Room Header Badge */}
        <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[#1C1C1E] border border-[#E8C27A]/30 text-xs font-semibold text-[#E8C27A] mb-3">
          <span>ROOM #{roomId}</span>
          <span>•</span>
          <span>{timeControl.name || `${Math.floor((timeControl.initialSeconds || 600) / 60)}+${timeControl.incrementSeconds || 0}`}</span>
        </div>

        <h2 className="font-condensed text-2xl sm:text-3xl font-extrabold tracking-wider text-[#FAF7F2] mb-1 uppercase">
          Match Assembled
        </h2>
        <p className="text-xs text-[#A1A1AA] mb-8">
          Both players have arrived. Confirm your readiness to initiate the clocks and begin the match.
        </p>

        {/* 2-Player Versus Arena Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-8">
          {/* WHITE PLAYER CARD */}
          <div
            className={`p-5 rounded-2xl border transition-all duration-300 text-left relative overflow-hidden ${
              whitePlayer?.isReady
                ? 'bg-emerald-500/10 border-emerald-500/50 shadow-lg shadow-emerald-950/40'
                : 'bg-[#131314] border-[#262628]'
            }`}
          >
            <div className="flex items-center justify-between mb-4">
              <span className="text-xs font-bold uppercase tracking-wider text-[#E8C27A] flex items-center gap-1.5 font-condensed">
                <span className="w-2.5 h-2.5 rounded-full bg-[#FAF7F2] border border-[#262628]" />
                White Player
              </span>
              <div className="w-8 h-8 flex items-center justify-center">
                <ChessPiece type="k" color="w" size={30} />
              </div>
            </div>

            {whitePlayer ? (
              <div>
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-12 h-12 rounded-full border-2 border-[#E8C27A]/40 bg-[#1C1C1E] flex items-center justify-center font-bold text-lg text-[#E8C27A]">
                    {whitePlayer.name?.charAt(0)?.toUpperCase() || 'W'}
                  </div>
                  <div>
                    <div className="font-semibold text-sm text-[#FAF7F2] flex items-center gap-1.5">
                      {whitePlayer.name || 'White Player'}
                      {myColor === 'w' && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#E8C27A]/20 text-[#E8C27A] font-bold">
                          (You)
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[#A1A1AA]">
                      Rating: {whitePlayer.rating || 1500}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-[#262628]/60 text-xs">
                  {whitePlayer.isReady ? (
                    <span className="text-emerald-400 font-bold flex items-center gap-1">
                      <CheckCircle2 className="w-4 h-4" /> Ready for battle
                    </span>
                  ) : (
                    <span className="text-[#A1A1AA] flex items-center gap-1">
                      <Loader2 className="w-4 h-4 animate-spin text-[#E8C27A]" /> Waiting for readiness...
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div className="py-6 text-center text-xs text-[#71717A]">
                Seat unassigned
              </div>
            )}
          </div>

          {/* BLACK PLAYER CARD */}
          <div
            className={`p-5 rounded-2xl border transition-all duration-300 text-left relative overflow-hidden ${
              blackPlayer?.isReady
                ? 'bg-emerald-500/10 border-emerald-500/50 shadow-lg shadow-emerald-950/40'
                : 'bg-[#131314] border-[#262628]'
            }`}
          >
            <div className="flex items-center justify-between mb-4">
              <span className="text-xs font-bold uppercase tracking-wider text-[#A1A1AA] flex items-center gap-1.5 font-condensed">
                <span className="w-2.5 h-2.5 rounded-full bg-[#110F0E] border border-[#71717A]" />
                Black Player
              </span>
              <div className="w-8 h-8 flex items-center justify-center">
                <ChessPiece type="k" color="b" size={30} />
              </div>
            </div>

            {blackPlayer ? (
              <div>
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-12 h-12 rounded-full border-2 border-[#71717A] bg-[#1C1C1E] flex items-center justify-center font-bold text-lg text-[#FAF7F2]">
                    {blackPlayer.name?.charAt(0)?.toUpperCase() || 'B'}
                  </div>
                  <div>
                    <div className="font-semibold text-sm text-[#FAF7F2] flex items-center gap-1.5">
                      {blackPlayer.name || 'Black Player'}
                      {myColor === 'b' && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#E8C27A]/20 text-[#E8C27A] font-bold">
                          (You)
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[#A1A1AA]">
                      Rating: {blackPlayer.rating || 1500}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-[#262628]/60 text-xs">
                  {blackPlayer.isReady ? (
                    <span className="text-emerald-400 font-bold flex items-center gap-1">
                      <CheckCircle2 className="w-4 h-4" /> Ready for battle
                    </span>
                  ) : (
                    <span className="text-[#A1A1AA] flex items-center gap-1">
                      <Loader2 className="w-4 h-4 animate-spin text-[#E8C27A]" /> Waiting for readiness...
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div className="py-6 text-center text-xs text-[#71717A]">
                Seat unassigned
              </div>
            )}
          </div>
        </div>

        {/* Readiness Button or Overseer Banner */}
        {isOverseer ? (
          <div className="py-3 px-4 rounded-xl bg-[#1C1C1E] border border-[#E8C27A]/30 text-xs text-[#E8C27A] font-medium font-condensed uppercase tracking-wider">
            You are overseeing this official fixture in read-only mode. Match will commence when both players are ready.
          </div>
        ) : isMeReady ? (
          <div className="py-3.5 px-6 rounded-xl bg-emerald-500/10 border border-emerald-500/40 text-emerald-400 font-condensed tracking-wider uppercase text-sm font-bold flex items-center justify-center gap-2 shadow-lg">
            <CheckCircle2 className="w-5 h-5 text-emerald-400" />
            You are ready. Waiting for opponent...
          </div>
        ) : (
          <button
            type="button"
            onClick={handleReadyClick}
            className="btn-gold w-full flex items-center justify-center gap-2 py-4 px-6 rounded-xl font-condensed tracking-wider uppercase text-base font-bold shadow-xl active:scale-[0.99] transition-all cursor-pointer"
          >
            <Play className="w-5 h-5 fill-current" />
            I Am Ready to Play
          </button>
        )}
      </div>
    </div>
  );
};

export default ReadyConfirmation;

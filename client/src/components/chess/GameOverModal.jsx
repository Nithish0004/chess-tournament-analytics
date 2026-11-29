import React, { useEffect, useRef } from 'react';
import confetti from 'canvas-confetti';
import { Trophy, Flag, Award, RotateCcw, ShieldCheck, Info, Shield } from 'lucide-react';
import { soundManager } from '../../utils/chessSound';

/**
 * End-of-Match Modal Dialog
 *
 * @param {object} props
 * @param {object} props.result - Match result object from backend
 * @param {'w'|'b'|null} props.myColor - Assigned color of current player
 * @param {boolean} [props.isOverseer=false] - Whether current user is a read-only overseer
 * @param {'CASUAL'|'TOURNAMENT'} [props.roomType='CASUAL']
 * @param {number} [props.totalMoves=0]
 * @param {() => void} props.onReturnToEntry - Exit callback
 */
export const GameOverModal = ({
  result,
  myColor,
  isOverseer = false,
  roomType = 'CASUAL',
  totalMoves = 0,
  onReturnToEntry,
}) => {
  const isDraw = result?.winner === 'draw';
  const isWinner =
    !isOverseer &&
    ((result?.winner === 'white' && myColor === 'w') ||
      (result?.winner === 'black' && myColor === 'b'));

  const hasFiredConfettiRef = useRef(false);

  useEffect(() => {
    if (isOverseer) {
      return;
    }

    if (isWinner) {
      soundManager.playVictory();

      // Trigger original victory confetti once, respecting reduced-motion accessibility
      if (!hasFiredConfettiRef.current) {
        hasFiredConfettiRef.current = true;
        const prefersReducedMotion =
          typeof window !== 'undefined' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;

        if (!prefersReducedMotion) {
          confetti({
            particleCount: 120,
            spread: 70,
            origin: { y: 0.6 },
            colors: ['#E8C27A', '#C6A15B', '#FAF7F2', '#F5D898'],
          });
        }
      }
    } else if (isDraw) {
      soundManager.playDraw();
    } else {
      soundManager.playDefeat();
    }
  }, [isWinner, isDraw, isOverseer]);

  const getReasonLabel = (reason) => {
    switch (reason?.toUpperCase()) {
      case 'CHECKMATE':
        return 'Checkmate';
      case 'WALKOVER':
        return 'Win by Walkover';
      case 'RESIGNATION':
        return 'Opponent Resigned';
      case 'TIMEOUT':
        return 'Time Forfeit';
      case 'STALEMATE':
        return 'Stalemate';
      case 'THREEFOLD_REPETITION':
        return 'Threefold Repetition';
      case 'FIFTY_MOVE_RULE':
        return '50-Move Rule';
      case 'INSUFFICIENT_MATERIAL':
        return 'Insufficient Material';
      case 'DRAW_AGREEMENT':
        return 'Mutual Draw Agreement';
      default:
        return reason || 'Concluded';
    }
  };

  const isTournament = roomType === 'TOURNAMENT';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-fade-in">
      <div className="p-6 sm:p-8 rounded-2xl max-w-md w-full border border-[#E8C27A]/30 bg-[#161617] text-center shadow-2xl relative overflow-hidden">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-48 h-20 bg-[#E8C27A]/10 blur-2xl pointer-events-none" />

        {/* Header Icon */}
        <div
          className={`mx-auto w-16 h-16 rounded-full flex items-center justify-center mb-4 shadow-lg border ${
            isOverseer
              ? 'bg-[#1C1C1E] border-[#E8C27A]/40 text-[#E8C27A]'
              : isWinner
              ? 'bg-[#1C1C1E] border-[#E8C27A]/40 text-[#E8C27A]'
              : isDraw
              ? 'bg-[#1C1C1E] border-[#71717A] text-[#FAF7F2]'
              : 'bg-rose-950/30 border-rose-500/40 text-rose-400'
          }`}
        >
          {isOverseer ? (
            <Shield className="w-8 h-8 text-[#E8C27A]" />
          ) : isWinner ? (
            <Trophy className="w-8 h-8 text-[#E8C27A] animate-bounce" />
          ) : isDraw ? (
            <Award className="w-8 h-8 text-[#E8C27A]" />
          ) : (
            <Flag className="w-8 h-8 text-rose-400" />
          )}
        </div>

        {/* Title */}
        <h2 className="font-condensed text-3xl sm:text-4xl font-extrabold tracking-wider mb-1 uppercase">
          {isOverseer ? (
            <span className="text-[#FAF7F2]">
              {result?.winner === 'white'
                ? 'WHITE VICTORY'
                : result?.winner === 'black'
                ? 'BLACK VICTORY'
                : 'MATCH DRAW'}
            </span>
          ) : isWinner ? (
            <span className="text-gold-gradient">VICTORY</span>
          ) : isDraw ? (
            <span className="text-[#FAF7F2]">DRAW</span>
          ) : (
            <span className="text-rose-400">DEFEAT</span>
          )}
        </h2>

        {/* Reason pill */}
        <div className="inline-block px-3.5 py-1 rounded-full bg-[#1C1C1E] border border-[#E8C27A]/30 text-xs font-semibold text-[#E8C27A] mb-3 font-condensed tracking-wider uppercase">
          {getReasonLabel(result?.reason)}
        </div>

        <p className="text-xs sm:text-sm text-[#A1A1AA] mb-6">
          {result?.message || 'Match has concluded.'}
        </p>

        {/* Match Statistics & Classification Card */}
        <div className="p-4 rounded-xl bg-[#131314] border border-[#262628] mb-6 text-left">
          <div className="grid grid-cols-2 gap-2 text-xs mb-3 pb-3 border-b border-[#262628]">
            <div>
              <span className="text-[#71717A] block">Match Format:</span>
              <span className="text-[#FAF7F2] font-semibold">{isTournament ? 'Official Tournament' : 'Casual Friendly'}</span>
            </div>
            <div>
              <span className="text-[#71717A] block">Total Moves:</span>
              <span className="text-[#FAF7F2] font-semibold">{Math.ceil(totalMoves / 2)} moves ({totalMoves} plies)</span>
            </div>
          </div>

          {/* Official Elo Rating Adjustments */}
          {result?.ratingChanges && result.ratingChanges.length > 0 && (
            <div className="mb-3 pb-3 border-b border-[#262628] space-y-1.5">
              <span className="text-[11px] text-[#C6A15B] font-bold block uppercase tracking-wider">
                Official Elo Adjustments
              </span>
              {result.ratingChanges.map((rc) => (
                <div key={rc.player_id} className="flex items-center justify-between text-xs">
                  <span className="text-[#FAF7F2] font-semibold">{rc.name}</span>
                  <div className="flex items-center gap-1.5 font-mono">
                    <span className="text-zinc-400">{rc.old_rating}</span>
                    <span className="text-zinc-600">→</span>
                    <span className="text-white font-bold">{rc.new_rating}</span>
                    <span
                      className={`text-[11px] font-bold ${
                        rc.rating_change > 0
                          ? 'text-emerald-400'
                          : rc.rating_change < 0
                          ? 'text-rose-400'
                          : 'text-zinc-400'
                      }`}
                    >
                      ({rc.rating_change >= 0 ? `+${rc.rating_change}` : rc.rating_change})
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Rating Disclosure */}
          <div className="flex items-start gap-2 text-xs text-[#A1A1AA]">
            {isTournament ? (
              <>
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>Official tournament result recorded authoritatively on server. Standings update pending arbiter review.</span>
              </>
            ) : (
              <>
                <Info className="w-4 h-4 text-[#E8C27A] shrink-0 mt-0.5" />
                <span>Casual match: Official tournament standings and Elo ratings are unaffected.</span>
              </>
            )}
          </div>
        </div>

        {/* Exit Action Button */}
        <button
          type="button"
          onClick={onReturnToEntry}
          className="btn-gold w-full flex items-center justify-center gap-2 py-3 px-6 rounded-xl font-condensed tracking-wider uppercase text-sm shadow-xl active:scale-[0.99] transition-all cursor-pointer font-bold"
        >
          <RotateCcw className="w-4 h-4" />
          Leave Match
        </button>
      </div>
    </div>
  );
};

export default GameOverModal;

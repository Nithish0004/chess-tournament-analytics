import React, { useEffect } from 'react';
import { Trophy, Flag, Award, RotateCcw, ShieldCheck, Info } from 'lucide-react';
import { soundManager } from '../../utils/chessSound';

/**
 * End-of-Match Modal Dialog
 *
 * @param {object} props
 * @param {object} props.result - Match result object from backend
 * @param {'w'|'b'|null} props.myColor - Assigned color of current player
 * @param {'CASUAL'|'TOURNAMENT'} [props.roomType='CASUAL']
 * @param {number} [props.totalMoves=0]
 * @param {() => void} props.onReturnToEntry - Exit callback
 */
export const GameOverModal = ({
  result,
  myColor,
  roomType = 'CASUAL',
  totalMoves = 0,
  onReturnToEntry,
}) => {
  const isDraw = result?.winner === 'draw';
  const isWinner =
    (result?.winner === 'white' && myColor === 'w') ||
    (result?.winner === 'black' && myColor === 'b');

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
            isWinner
              ? 'bg-[#1C1C1E] border-[#E8C27A]/40 text-[#E8C27A]'
              : isDraw
              ? 'bg-[#1C1C1E] border-[#71717A] text-[#FAF7F2]'
              : 'bg-rose-950/30 border-rose-500/40 text-rose-400'
          }`}
        >
          {isWinner ? (
            <Trophy className="w-8 h-8 text-[#E8C27A] animate-bounce" />
          ) : isDraw ? (
            <Award className="w-8 h-8 text-[#E8C27A]" />
          ) : (
            <Flag className="w-8 h-8 text-rose-400" />
          )}
        </div>

        {/* Title */}
        <h2 className="font-condensed text-3xl sm:text-4xl font-extrabold tracking-wider mb-1 uppercase">
          {isWinner ? (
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

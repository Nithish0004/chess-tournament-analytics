import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Trophy,
  Clock,
  Swords,
  ScrollText,
  Loader2,
  AlertCircle,
  ShieldAlert,
} from 'lucide-react';
import { Chessboard } from './Chessboard';
import { getCasualMatchDetailsApi } from '../../api';
import { soundManager } from '../../utils/chessSound';

const INITIAL_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/**
 * Match Replay Modal
 * Displays completed casual game details, move list, PGN, and step-by-step board replay.
 */
export const MatchReplayModal = ({ isOpen, matchId, initialMatch, onClose }) => {
  const [matchData, setMatchData] = useState(initialMatch || null);
  const [loading, setLoading] = useState(!initialMatch);
  const [error, setError] = useState(null);
  const [currentPly, setCurrentPly] = useState(0); // 0 = initial position
  const [isPlaying, setIsPlaying] = useState(false);
  const [orientation, setOrientation] = useState('w');

  useEffect(() => {
    if (!isOpen) return;

    if (matchId) {
      setLoading(true);
      setError(null);
      getCasualMatchDetailsApi(matchId)
        .then((res) => {
          if (res.success && res.match) {
            setMatchData(res.match);
            // Default to starting at the final position
            const totalMoves = res.match.moves?.length || 0;
            setCurrentPly(totalMoves);
          } else {
            setError('Could not load match details.');
          }
        })
        .catch((err) => {
          setError(err.response?.data?.error || err.userMessage || 'Failed to fetch match replay.');
        })
        .finally(() => {
          setLoading(false);
        });
    } else if (initialMatch) {
      setMatchData(initialMatch);
      setCurrentPly(initialMatch.moves?.length || 0);
      setLoading(false);
    }
  }, [isOpen, matchId, initialMatch]);

  // Autoplay effect
  useEffect(() => {
    if (!isPlaying || !matchData?.moves) return;

    if (currentPly >= matchData.moves.length) {
      setIsPlaying(false);
      return;
    }

    const timer = setTimeout(() => {
      setCurrentPly((prev) => {
        const next = prev + 1;
        soundManager.playMove();
        if (next >= matchData.moves.length) {
          setIsPlaying(false);
        }
        return next;
      });
    }, 1000);

    return () => clearTimeout(timer);
  }, [isPlaying, currentPly, matchData]);

  if (!isOpen) return null;

  const moves = matchData?.moves || [];

  // Determine current FEN and last move based on currentPly
  const { currentFen, lastMove } = useMemo(() => {
    if (currentPly === 0 || moves.length === 0) {
      return { currentFen: INITIAL_FEN, lastMove: null };
    }
    const targetMove = moves[currentPly - 1];
    return {
      currentFen: targetMove?.fenAfter || INITIAL_FEN,
      lastMove: targetMove ? { from: targetMove.from, to: targetMove.to } : null,
    };
  }, [moves, currentPly]);

  // Pair moves into rounds (White + Black)
  const movePairs = useMemo(() => {
    const pairs = [];
    for (let i = 0; i < moves.length; i += 2) {
      pairs.push({
        roundNum: Math.floor(i / 2) + 1,
        white: { ...moves[i], plyIndex: i + 1 },
        black: moves[i + 1] ? { ...moves[i + 1], plyIndex: i + 2 } : null,
      });
    }
    return pairs;
  }, [moves]);

  const handleStep = (plyIndex) => {
    setIsPlaying(false);
    soundManager.playClick();
    setCurrentPly(Math.max(0, Math.min(moves.length, plyIndex)));
  };

  const toggleOrientation = () => {
    soundManager.playClick();
    setOrientation((prev) => (prev === 'w' ? 'b' : 'w'));
  };

  const getOutcomeBadge = () => {
    const outcome = matchData?.outcome;
    if (outcome === 'WHITE') {
      return <span className="px-2 py-0.5 rounded bg-emerald-950/60 border border-emerald-500/40 text-emerald-400 font-bold text-xs">White Won (1-0)</span>;
    }
    if (outcome === 'BLACK') {
      return <span className="px-2 py-0.5 rounded bg-emerald-950/60 border border-emerald-500/40 text-emerald-400 font-bold text-xs">Black Won (0-1)</span>;
    }
    return <span className="px-2 py-0.5 rounded bg-amber-950/60 border border-amber-500/40 text-amber-400 font-bold text-xs">Draw (½-½)</span>;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/85 backdrop-blur-md animate-fade-in overflow-y-auto">
      <div className="bg-[#141824] border border-[#262628] rounded-2xl w-full max-w-4xl shadow-2xl overflow-hidden my-auto relative">
        {/* Modal Header */}
        <div className="flex items-center justify-between p-4 sm:p-5 border-b border-[#262628] bg-[#161617]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#1C1C1E] border border-[#E8C27A]/30 flex items-center justify-center text-[#E8C27A]">
              <Swords className="w-5 h-5 text-[#E8C27A]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-condensed text-xl font-bold text-[#FAF7F2] tracking-wider uppercase">
                  Casual Match Replay
                </h3>
                <span className="text-[10px] font-condensed font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[#E8C27A]/15 text-[#E8C27A] border border-[#E8C27A]/30">
                  UNRATED
                </span>
              </div>
              <p className="text-xs text-[#71717A] font-mono">
                Room #{matchData?.roomId || matchId} • {matchData?.timeControl?.name || 'Casual'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-[#71717A] hover:text-[#FAF7F2] rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        {loading ? (
          <div className="p-16 text-center">
            <Loader2 className="w-8 h-8 animate-spin text-[#E8C27A] mx-auto mb-3" />
            <p className="text-xs text-[#A1A1AA] font-mono">Loading move history and board position...</p>
          </div>
        ) : error ? (
          <div className="p-10 text-center space-y-3">
            <AlertCircle className="w-8 h-8 text-rose-400 mx-auto" />
            <p className="text-sm text-rose-300">{error}</p>
            <button
              type="button"
              onClick={onClose}
              className="btn-gold py-2 px-5 rounded-xl font-condensed text-xs uppercase font-bold"
            >
              Close
            </button>
          </div>
        ) : (
          <div className="p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left: Chessboard & Controls (7 cols) */}
            <div className="lg:col-span-7 flex flex-col items-center">
              {/* Top Player (Black by default) */}
              <div className="w-full max-w-[440px] flex items-center justify-between p-2.5 rounded-t-xl bg-[#131314] border border-[#262628] border-b-0 text-xs">
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full bg-zinc-900 border border-zinc-600" />
                  <span className="font-semibold text-[#FAF7F2]">
                    {orientation === 'w' ? matchData?.blackPlayer?.name : matchData?.whitePlayer?.name}
                  </span>
                  <span className="text-[#71717A]">
                    ({orientation === 'w' ? matchData?.blackPlayer?.rating || 1500 : matchData?.whitePlayer?.rating || 1500})
                  </span>
                </div>
                {orientation === 'w' ? (
                  matchData?.outcome === 'BLACK' ? <span className="text-emerald-400 font-bold text-[10px]">WINNER</span> : null
                ) : (
                  matchData?.outcome === 'WHITE' ? <span className="text-emerald-400 font-bold text-[10px]">WINNER</span> : null
                )}
              </div>

              {/* Board Canvas */}
              <div className="w-full max-w-[440px]">
                <Chessboard
                  fen={currentFen}
                  orientation={orientation}
                  interactive={false}
                  lastMove={lastMove}
                />
              </div>

              {/* Bottom Player (White by default) */}
              <div className="w-full max-w-[440px] flex items-center justify-between p-2.5 rounded-b-xl bg-[#131314] border border-[#262628] border-t-0 text-xs mb-3">
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full bg-zinc-200 border border-white" />
                  <span className="font-semibold text-[#FAF7F2]">
                    {orientation === 'w' ? matchData?.whitePlayer?.name : matchData?.blackPlayer?.name}
                  </span>
                  <span className="text-[#71717A]">
                    ({orientation === 'w' ? matchData?.whitePlayer?.rating || 1500 : matchData?.blackPlayer?.rating || 1500})
                  </span>
                </div>
                {orientation === 'w' ? (
                  matchData?.outcome === 'WHITE' ? <span className="text-emerald-400 font-bold text-[10px]">WINNER</span> : null
                ) : (
                  matchData?.outcome === 'BLACK' ? <span className="text-emerald-400 font-bold text-[10px]">WINNER</span> : null
                )}
              </div>

              {/* Playback Controls */}
              <div className="w-full max-w-[440px] flex items-center justify-between p-2.5 rounded-xl bg-[#131314] border border-[#262628]">
                <button
                  type="button"
                  onClick={toggleOrientation}
                  title="Flip board orientation"
                  className="p-2 text-[#71717A] hover:text-[#FAF7F2] hover:bg-[#1C1C1E] rounded-lg transition-colors cursor-pointer text-xs flex items-center gap-1 font-condensed uppercase tracking-wider"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Flip
                </button>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleStep(0)}
                    disabled={currentPly === 0}
                    title="First move"
                    className="p-2 text-[#A1A1AA] hover:text-[#FAF7F2] hover:bg-[#1C1C1E] disabled:opacity-30 rounded-lg transition-colors cursor-pointer"
                  >
                    <SkipBack className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStep(currentPly - 1)}
                    disabled={currentPly === 0}
                    title="Previous move"
                    className="p-2 text-[#A1A1AA] hover:text-[#FAF7F2] hover:bg-[#1C1C1E] disabled:opacity-30 rounded-lg transition-colors cursor-pointer"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsPlaying(!isPlaying)}
                    disabled={moves.length === 0}
                    title={isPlaying ? 'Pause' : 'Play'}
                    className="p-2 bg-[#E8C27A] hover:bg-[#d4af37] text-black font-bold rounded-lg transition-all cursor-pointer"
                  >
                    {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-black" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStep(currentPly + 1)}
                    disabled={currentPly >= moves.length}
                    title="Next move"
                    className="p-2 text-[#A1A1AA] hover:text-[#FAF7F2] hover:bg-[#1C1C1E] disabled:opacity-30 rounded-lg transition-colors cursor-pointer"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStep(moves.length)}
                    disabled={currentPly >= moves.length}
                    title="Last move"
                    className="p-2 text-[#A1A1AA] hover:text-[#FAF7F2] hover:bg-[#1C1C1E] disabled:opacity-30 rounded-lg transition-colors cursor-pointer"
                  >
                    <SkipForward className="w-4 h-4" />
                  </button>
                </div>

                <span className="text-xs font-mono text-[#E8C27A] font-bold">
                  {currentPly} / {moves.length}
                </span>
              </div>
            </div>

            {/* Right: Match Stats & Move History (5 cols) */}
            <div className="lg:col-span-5 space-y-4">
              {/* Match Summary Card */}
              <div className="p-4 rounded-xl bg-[#131314] border border-[#262628] space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#71717A] uppercase tracking-wider font-condensed font-bold">
                    Result & Reason
                  </span>
                  {getOutcomeBadge()}
                </div>
                <div className="text-xs text-[#FAF7F2] space-y-1">
                  <div className="flex justify-between">
                    <span className="text-[#71717A]">Conclusion:</span>
                    <span className="font-semibold">{matchData?.endReason?.replace(/_/g, ' ') || 'Finished'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#71717A]">Total Plies:</span>
                    <span className="font-mono">{moves.length} plies ({Math.ceil(moves.length / 2)} moves)</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#71717A]">Duration:</span>
                    <span className="font-mono">{Math.floor((matchData?.durationSeconds || 0) / 60)}m {(matchData?.durationSeconds || 0) % 60}s</span>
                  </div>
                </div>
              </div>

              {/* Move List Panel */}
              <div className="p-4 rounded-xl bg-[#131314] border border-[#262628]">
                <div className="flex items-center justify-between pb-2 mb-2 border-b border-[#262628]">
                  <span className="text-xs font-condensed font-bold uppercase tracking-wider text-[#FAF7F2]">
                    Move History
                  </span>
                  <span className="text-[10px] text-[#71717A] font-mono">
                    Click move to jump
                  </span>
                </div>

                <div className="h-64 overflow-y-auto space-y-1 pr-1 text-xs font-mono">
                  {movePairs.length === 0 ? (
                    <div className="text-center text-[#71717A] py-12">No recorded moves</div>
                  ) : (
                    movePairs.map((pair) => {
                      const isWhiteActive = currentPly === pair.white.plyIndex;
                      const isBlackActive = pair.black && currentPly === pair.black.plyIndex;

                      return (
                        <div key={pair.roundNum} className="grid grid-cols-12 py-1 px-2 rounded hover:bg-[#1C1C1E] transition-colors items-center">
                          <span className="col-span-2 text-[#71717A]">{pair.roundNum}.</span>
                          <button
                            type="button"
                            onClick={() => handleStep(pair.white.plyIndex)}
                            className={`col-span-5 text-left py-0.5 px-1.5 rounded cursor-pointer transition-colors ${
                              isWhiteActive
                                ? 'bg-[#E8C27A] text-black font-bold'
                                : 'text-[#FAF7F2] hover:text-[#E8C27A]'
                            }`}
                          >
                            {pair.white.san}
                          </button>
                          {pair.black ? (
                            <button
                              type="button"
                              onClick={() => handleStep(pair.black.plyIndex)}
                              className={`col-span-5 text-left py-0.5 px-1.5 rounded cursor-pointer transition-colors ${
                                isBlackActive
                                  ? 'bg-[#E8C27A] text-black font-bold'
                                  : 'text-[#FAF7F2] hover:text-[#E8C27A]'
                              }`}
                            >
                              {pair.black.san}
                            </button>
                          ) : (
                            <span className="col-span-5" />
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* PGN Collapsible Viewer */}
              {matchData?.pgn && (
                <details className="group rounded-xl bg-[#131314] border border-[#262628] p-3 text-xs">
                  <summary className="font-condensed font-bold uppercase tracking-wider text-[#A1A1AA] hover:text-[#FAF7F2] cursor-pointer flex items-center justify-between">
                    <span>Export PGN Notation</span>
                    <span className="text-[10px] text-[#71717A] group-open:rotate-180 transition-transform">▼</span>
                  </summary>
                  <pre className="mt-2 p-2.5 rounded bg-[#0c0f17] text-[#A1A1AA] font-mono text-[11px] overflow-x-auto whitespace-pre-wrap select-all">
                    {matchData.pgn}
                  </pre>
                </details>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default MatchReplayModal;

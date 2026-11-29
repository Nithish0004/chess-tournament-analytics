import React, { useState, useEffect, useMemo } from 'react';
import { Chess } from 'chess.js';
import { ChessPiece } from './ChessPiece';
import { PromotionModal } from './PromotionModal';
import { soundManager } from '../../utils/chessSound';

/**
 * Server-Synchronized Responsive Chessboard Component
 *
 * @param {object} props
 * @param {string} props.fen - Authoritative FEN from backend
 * @param {'w'|'b'} [props.orientation='w'] - Visual orientation
 * @param {'w'|'b'} [props.myColor='w'] - Assigned color of current player
 * @param {boolean} [props.interactive=true] - Whether board accepts input
 * @param {{ from: string, to: string }|null} [props.lastMove=null] - Last played move squares
 * @param {(move: { from: string, to: string, promotion?: string }) => void} props.onMove - Callback
 */
export const Chessboard = ({
  fen,
  orientation = 'w',
  myColor = 'w',
  interactive = true,
  lastMove = null,
  onMove,
}) => {
  const [chessInstance, setChessInstance] = useState(() => new Chess(fen));
  const [selectedSquare, setSelectedSquare] = useState(null);
  const [legalMoves, setLegalMoves] = useState([]);
  const [pendingPromotion, setPendingPromotion] = useState(null);
  const [draggingSquare, setDraggingSquare] = useState(null);

  // Sync internal chess validation instance with authoritative server FEN
  useEffect(() => {
    try {
      const c = new Chess(fen);
      setChessInstance(c);
      setSelectedSquare(null);
      setLegalMoves([]);
    } catch (e) {
      console.error('[CHESSBOARD] Invalid FEN received:', e);
    }
  }, [fen]);

  const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const ranks = ['8', '7', '6', '5', '4', '3', '2', '1'];

  const displayFiles = orientation === 'w' ? files : [...files].reverse();
  const displayRanks = orientation === 'w' ? ranks : [...ranks].reverse();

  // Find King square if currently in check
  const inCheckSquare = useMemo(() => {
    if (!chessInstance.inCheck()) return null;
    const turn = chessInstance.turn();
    const board = chessInstance.board();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = board[r][c];
        if (piece && piece.type === 'k' && piece.color === turn) {
          const file = files[c];
          const rank = ranks[r];
          return `${file}${rank}`;
        }
      }
    }
    return null;
  }, [chessInstance, fen]);

  // Execute move or trigger pawn promotion modal
  const executeMove = (from, to) => {
    const piece = chessInstance.get(from);
    if (!piece) return;

    // Detect Pawn Promotion (rank 8 for white, rank 1 for black)
    const isPromotion =
      piece.type === 'p' &&
      ((piece.color === 'w' && to[1] === '8') || (piece.color === 'b' && to[1] === '1'));

    if (isPromotion) {
      setPendingPromotion({ from, to });
      return;
    }

    // Play optimistic audio feedback
    const targetPiece = chessInstance.get(to);
    if (targetPiece) {
      soundManager.playCapture();
    } else if (piece.type === 'k' && Math.abs(from.charCodeAt(0) - to.charCodeAt(0)) === 2) {
      soundManager.playCastle();
    } else {
      soundManager.playMove();
    }

    setSelectedSquare(null);
    setLegalMoves([]);

    if (typeof onMove === 'function') {
      onMove({ from, to });
    }
  };

  const handlePromotionSelect = (promotedPiece) => {
    if (!pendingPromotion) return;
    const { from, to } = pendingPromotion;
    setPendingPromotion(null);

    soundManager.playMove();
    setSelectedSquare(null);
    setLegalMoves([]);

    if (typeof onMove === 'function') {
      onMove({ from, to, promotion: promotedPiece });
    }
  };

  // Click-to-move handler
  const handleSquareClick = (square) => {
    if (!interactive) return;

    const piece = chessInstance.get(square);
    const isCurrentTurn = chessInstance.turn() === myColor;

    // If a square is already selected, check if clicking a destination square
    if (selectedSquare) {
      if (selectedSquare === square) {
        // Deselect
        setSelectedSquare(null);
        setLegalMoves([]);
        return;
      }

      const isLegal = legalMoves.some((m) => m.to === square);
      if (isLegal) {
        executeMove(selectedSquare, square);
        return;
      }
    }

    // Selecting a new square
    if (piece && piece.color === myColor && isCurrentTurn) {
      setSelectedSquare(square);
      soundManager.playClick();

      // Query legal moves for this square from chess.js
      const moves = chessInstance.moves({ square, verbose: true });
      setLegalMoves(
        moves.map((m) => ({
          to: m.to,
          captured: Boolean(m.captured),
        }))
      );
    } else {
      setSelectedSquare(null);
      setLegalMoves([]);
    }
  };

  // Drag and drop handlers
  const handleDragStart = (e, square) => {
    if (!interactive) {
      e.preventDefault();
      return;
    }
    const piece = chessInstance.get(square);
    if (!piece || piece.color !== myColor || chessInstance.turn() !== myColor) {
      e.preventDefault();
      return;
    }

    setDraggingSquare(square);
    setSelectedSquare(square);

    const moves = chessInstance.moves({ square, verbose: true });
    setLegalMoves(
      moves.map((m) => ({
        to: m.to,
        captured: Boolean(m.captured),
      }))
    );

    e.dataTransfer.setData('text/plain', square);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };

  const handleDrop = (e, targetSquare) => {
    e.preventDefault();
    const fromSquare = e.dataTransfer.getData('text/plain') || draggingSquare;
    setDraggingSquare(null);

    if (fromSquare && fromSquare !== targetSquare) {
      const isLegal = legalMoves.some((m) => m.to === targetSquare);
      if (isLegal) {
        executeMove(fromSquare, targetSquare);
      } else {
        setSelectedSquare(null);
        setLegalMoves([]);
      }
    }
  };

  return (
    <div className="relative flex flex-col items-center justify-center select-none w-full max-w-full">
      {/* Outer Luxury Wooden Frame with Inlay and Corner Metallic Accents */}
      <div className="wood-board-bevel rounded-xl p-2.5 sm:p-4 shadow-2xl relative max-w-full">
        {/* Corner Metallic Gold Screws/Accents */}
        <div className="absolute top-1.5 left-1.5 w-2 h-2 rounded-full bg-[#E8C27A] border border-[#F5D898]/80 shadow-xs pointer-events-none" />
        <div className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#E8C27A] border border-[#F5D898]/80 shadow-xs pointer-events-none" />
        <div className="absolute bottom-1.5 left-1.5 w-2 h-2 rounded-full bg-[#E8C27A] border border-[#F5D898]/80 shadow-xs pointer-events-none" />
        <div className="absolute bottom-1.5 right-1.5 w-2 h-2 rounded-full bg-[#E8C27A] border border-[#F5D898]/80 shadow-xs pointer-events-none" />

        {/* Top File Coordinates */}
        <div className="grid grid-cols-8 h-4 mb-1 text-center font-mono text-[10px] sm:text-xs font-bold text-[#E8C27A]/90">
          {displayFiles.map((file) => (
            <div key={`top-${file}`} className="flex items-center justify-center">
              {file}
            </div>
          ))}
        </div>

        {/* Board Center with Left/Right Rank Coordinates */}
        <div className="flex items-center">
          {/* Left Rank Coordinates */}
          <div className="flex flex-col justify-between w-4 mr-1 text-center font-mono text-[10px] sm:text-xs font-bold text-[#E8C27A]/90 h-[min(82vw,510px)]">
            {displayRanks.map((rank) => (
              <div key={`left-${rank}`} className="flex-1 flex items-center justify-center">
                {rank}
              </div>
            ))}
          </div>

          {/* 8x8 Playable Chessboard Grid */}
          <div className="grid grid-cols-8 grid-rows-8 w-[min(82vw,510px)] h-[min(82vw,510px)] border border-[#161413] rounded shadow-inner overflow-hidden">
            {displayRanks.map((rank, rankIdx) =>
              displayFiles.map((file, fileIdx) => {
                const square = `${file}${rank}`;
                const isLight = (fileIdx + rankIdx) % 2 === 0;
                const piece = chessInstance.get(square);
                const isSelected = selectedSquare === square;
                const isLastMove = lastMove?.from === square || lastMove?.to === square;
                const isInCheck = inCheckSquare === square;
                const legalMove = legalMoves.find((m) => m.to === square);

                return (
                  <div
                    key={square}
                    onClick={() => handleSquareClick(square)}
                    onDragOver={handleDragOver}
                    onDrop={(e) => handleDrop(e, square)}
                    className={`relative flex items-center justify-center cursor-pointer transition-colors duration-100 ${
                      isLight ? 'wood-square-light' : 'wood-square-dark'
                    } ${isSelected ? 'square-selected' : ''} ${
                      isLastMove ? 'square-last-move' : ''
                    } ${isInCheck ? 'square-in-check' : ''}`}
                  >
                    {/* Legal Move Indicator (solid dot for empty, ring for capture) */}
                    {legalMove && (
                      <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none">
                        {legalMove.captured ? (
                          <div className="w-[85%] h-[85%] rounded-full border-4 border-[#E8C27A]/80 animate-pulse" />
                        ) : (
                          <div className="w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full bg-[#E8C27A]/90 shadow-sm shadow-black" />
                        )}
                      </div>
                    )}

                    {/* Chess Piece with Drag & Touch Support */}
                    {piece && (
                      <div
                        draggable={interactive && piece.color === myColor && chessInstance.turn() === myColor}
                        onDragStart={(e) => handleDragStart(e, square)}
                        className="w-[88%] h-[88%] flex items-center justify-center cursor-grab active:cursor-grabbing z-10"
                      >
                        <ChessPiece
                          type={piece.type}
                          color={piece.color}
                          isDragging={draggingSquare === square}
                        />
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Right Rank Coordinates */}
          <div className="flex flex-col justify-between w-4 ml-1 text-center font-mono text-[10px] sm:text-xs font-bold text-[#E8C27A]/90 h-[min(82vw,510px)]">
            {displayRanks.map((rank) => (
              <div key={`right-${rank}`} className="flex-1 flex items-center justify-center">
                {rank}
              </div>
            ))}
          </div>
        </div>

        {/* Bottom File Coordinates */}
        <div className="grid grid-cols-8 h-4 mt-1 text-center font-mono text-[10px] sm:text-xs font-bold text-[#E8C27A]/90">
          {displayFiles.map((file) => (
            <div key={`bot-${file}`} className="flex items-center justify-center">
              {file}
            </div>
          ))}
        </div>
      </div>

      {/* Pawn Promotion Modal */}
      {pendingPromotion && (
        <PromotionModal
          color={myColor}
          onSelect={handlePromotionSelect}
          onCancel={() => {
            setPendingPromotion(null);
            setSelectedSquare(null);
            setLegalMoves([]);
          }}
        />
      )}
    </div>
  );
};

export default Chessboard;

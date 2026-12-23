import { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { Chessboard } from 'react-chessboard';
import { getBoardTheme } from '../utils/boardThemes.js';
import { PromotionPicker } from './PromotionPicker.jsx';

const STARTING_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

function parseUci(uci) {
  if (typeof uci !== 'string' || uci.length < 4) return null;
  return {
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
  };
}

export function ChessBoardView({
  phase,
  initialFen,
  fen,
  puzzleIndex,
  lastReply,
  submittedMove,
  moveAck,
  puzzleOutcome,
  reviewPuzzle = null,
  boardTheme = 'chestnut',
  waitSeconds,
  onSubmitMove,
  onResizeBoard = null,
  children,
}) {
  const frameRef = useRef(null);
  const [boardWidth, setBoardWidth] = useState(640);
  const [selectedSquare, setSelectedSquare] = useState(null);
  const [pendingPromotion, setPendingPromotion] = useState(null);

  const activeBoardTheme = getBoardTheme(boardTheme);

  const handleResizePointerDown = (e) => {
    if (!onResizeBoard || !frameRef.current) return;
    e.preventDefault();
    e.stopPropagation();

    const startX = e.clientX;
    const startY = e.clientY;
    const startWidth = frameRef.current.getBoundingClientRect().width;

    const handleMove = (moveEvent) => {
      // Diagonal drag resizes smoothly, strictly capped to keep zero scrollbars.
      const deltaX = moveEvent.clientX - startX;
      const deltaY = moveEvent.clientY - startY;
      const delta = Math.abs(deltaY) > Math.abs(deltaX) ? deltaY : deltaX;
      const isWide = window.innerWidth >= 1080;
      const maxAllowed = isWide
        ? Math.max(380, Math.min(920, Math.floor(Math.min(window.innerWidth - 670, window.innerHeight - 36))))
        : Math.max(300, Math.min(640, Math.floor(Math.min(window.innerWidth - 20, window.innerHeight - 300))));
      const next = Math.max(340, Math.min(maxAllowed, startWidth + delta));
      onResizeBoard(next);
    };

    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
  };

  useEffect(() => {
    const el = frameRef.current;
    if (!el) return undefined;

    const updateSize = () => {
      const next = Math.floor(el.clientWidth);
      if (next > 0) setBoardWidth(next);
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setSelectedSquare(null);
    setPendingPromotion(null);
  }, [fen, phase, puzzleIndex]);

  const isReviewing = Boolean(reviewPuzzle && reviewPuzzle.fen);
  const baseFen = isReviewing ? reviewPuzzle.fen : initialFen || fen || STARTING_FEN;
  const activeFen = isReviewing ? reviewPuzzle.fen : fen || STARTING_FEN;
  const orientationColor = useMemo(() => (baseFen.split(' ')[1] === 'b' ? 'b' : 'w'), [baseFen]);
  const sideToMove = useMemo(() => (activeFen.split(' ')[1] === 'b' ? 'b' : 'w'), [activeFen]);
  const orientation = orientationColor === 'b' ? 'black' : 'white';
  const isInteractive = !isReviewing && phase === 'playing' && Boolean(fen) && !pendingPromotion;

  const myPuzzleStatus =
    puzzleOutcome?.myResult?.status || moveAck?.outcome || null;

  const immediateFirstMoveUci =
    puzzleOutcome?.firstMoveUci || moveAck?.firstMoveUci || null;
  const immediateSolution =
    puzzleOutcome?.solution || moveAck?.solution || null;

  // Reveal the solution arrow immediately once THIS player finishes (wrong/timeout).
  const showSolutionArrow =
    !isReviewing &&
    (phase === 'submitted' || phase === 'intermission') &&
    myPuzzleStatus !== 'correct' &&
    Boolean(immediateFirstMoveUci);

  const reviewArrow = useMemo(() => {
    if (!isReviewing || !reviewPuzzle?.firstMoveUci) return null;
    return parseUci(reviewPuzzle.firstMoveUci);
  }, [isReviewing, reviewPuzzle]);

  const intermissionArrow = useMemo(() => {
    if (!showSolutionArrow) return null;
    return parseUci(immediateFirstMoveUci);
  }, [showSolutionArrow, immediateFirstMoveUci]);

  const displayFen = useMemo(() => {
    if (isReviewing) return reviewPuzzle.fen;
    if (phase === 'checking' && submittedMove?.resultFen) {
      return submittedMove.resultFen;
    }
    if (phase === 'submitted' || phase === 'intermission' || phase === 'ended') {
      if (myPuzzleStatus === 'correct' && submittedMove?.resultFen) {
        return submittedMove.resultFen;
      }
      if (showSolutionArrow && initialFen) return initialFen;
      if (submittedMove?.resultFen) return submittedMove.resultFen;
      if (fen) return fen;
    }
    return activeFen;
  }, [isReviewing, reviewPuzzle, phase, submittedMove, myPuzzleStatus, showSolutionArrow, initialFen, fen, activeFen]);

  const legalTargets = useMemo(() => {
    if (!isInteractive || !selectedSquare) return [];
    try {
      const chess = new Chess(fen);
      return chess.moves({ square: selectedSquare, verbose: true });
    } catch {
      return [];
    }
  }, [isInteractive, selectedSquare, fen]);

  const customSquareStyles = useMemo(() => {
    const styles = {};

    if (isReviewing) {
      if (reviewPuzzle.myFirstWrongMove) {
        styles[reviewPuzzle.myFirstWrongMove.from] = {
          backgroundColor: 'rgba(212, 101, 92, 0.34)',
        };
        styles[reviewPuzzle.myFirstWrongMove.to] = {
          backgroundColor: 'rgba(212, 101, 92, 0.44)',
        };
      }
      if (reviewArrow) {
        styles[reviewArrow.from] = { backgroundColor: 'rgba(150, 181, 109, 0.36)' };
        styles[reviewArrow.to] = { backgroundColor: 'rgba(150, 181, 109, 0.5)' };
      }
      return styles;
    }

    if (phase === 'playing' && lastReply) {
      styles[lastReply.from] = { backgroundColor: 'rgba(251, 191, 36, 0.28)' };
      styles[lastReply.to] = { backgroundColor: 'rgba(251, 191, 36, 0.4)' };
    }

    if (phase === 'playing' && selectedSquare) {
      styles[selectedSquare] = {
        backgroundColor: 'rgba(251, 191, 36, 0.46)',
      };
      for (const move of legalTargets) {
        styles[move.to] = move.captured
          ? {
              background:
                'radial-gradient(circle, rgba(0,0,0,0) 58%, rgba(20, 24, 28, 0.45) 60%)',
            }
          : {
              background:
                'radial-gradient(circle, rgba(20, 24, 28, 0.34) 22%, rgba(0,0,0,0) 24%)',
            };
      }
    }

    if (
      (phase === 'checking' || phase === 'submitted' || phase === 'intermission' || phase === 'ended') &&
      submittedMove
    ) {
      const highlight =
        myPuzzleStatus === 'correct'
          ? 'rgba(150, 181, 109, 0.46)'
          : myPuzzleStatus === 'wrong' || myPuzzleStatus === 'invalid'
            ? 'rgba(212, 101, 92, 0.42)'
            : 'rgba(197, 146, 71, 0.36)';
      styles[submittedMove.from] = { backgroundColor: highlight };
      styles[submittedMove.to] = { backgroundColor: highlight };
    }

    if (showSolutionArrow && intermissionArrow) {
      styles[intermissionArrow.from] = { backgroundColor: 'rgba(150, 181, 109, 0.36)' };
      styles[intermissionArrow.to] = { backgroundColor: 'rgba(150, 181, 109, 0.5)' };
    }

    return styles;
  }, [isReviewing, reviewPuzzle, reviewArrow, phase, lastReply, selectedSquare, legalTargets, submittedMove, myPuzzleStatus, showSolutionArrow, intermissionArrow]);

  const customArrows = useMemo(() => {
    if (isReviewing && reviewArrow) {
      return [[reviewArrow.from, reviewArrow.to, 'rgba(130, 162, 88, 0.92)']];
    }
    if (showSolutionArrow && intermissionArrow) {
      return [[intermissionArrow.from, intermissionArrow.to, 'rgba(130, 162, 88, 0.92)']];
    }
    return [];
  }, [isReviewing, reviewArrow, showSolutionArrow, intermissionArrow]);

  const attemptMove = (from, to, promotion = null) => {
    if (isReviewing || phase !== 'playing' || !fen) return false;
    try {
      const chess = new Chess(fen);
      const candidates = chess.moves({ square: from, verbose: true }).filter((m) => m.to === to);
      if (candidates.length === 0) return false;

      const isPromotionMove = candidates.some((m) => Boolean(m.promotion));
      if (isPromotionMove && !promotion) {
        setSelectedSquare(null);
        setPendingPromotion({ from, to });
        return false;
      }

      const moveObj = promotion ? { from, to, promotion } : { from, to };
      const applied = chess.move(moveObj);
      if (!applied) return false;

      setSelectedSquare(null);
      setPendingPromotion(null);
      onSubmitMove({
        from: applied.from,
        to: applied.to,
        promotion: applied.promotion || undefined,
        resultFen: chess.fen(),
      });
      return true;
    } catch {
      return false;
    }
  };

  const handlePieceDrop = (sourceSquare, targetSquare) => {
    if (!isInteractive) return false;
    return attemptMove(sourceSquare, targetSquare);
  };

  const handleSquareClick = (square) => {
    if (!isInteractive || !fen) return;

    if (selectedSquare === square) {
      setSelectedSquare(null);
      return;
    }

    if (selectedSquare) {
      const moved = attemptMove(selectedSquare, square);
      if (moved) return;
    }

    try {
      const chess = new Chess(fen);
      const piece = chess.get(square);
      if (piece && piece.color === sideToMove) {
        setSelectedSquare(square);
      } else {
        setSelectedSquare(null);
      }
    } catch {
      setSelectedSquare(null);
    }
  };

  const handlePromotionSelect = (piece) => {
    if (!pendingPromotion) return;
    const { from, to } = pendingPromotion;
    setPendingPromotion(null);
    attemptMove(from, to, piece);
  };

  const isWaiting = !isReviewing && (phase === 'idle' || phase === 'queuing');
  const boardKey = isReviewing
    ? `rev-${reviewPuzzle.puzzleIndex}-${reviewPuzzle.fen}`
    : phase === 'idle' || phase === 'queuing'
      ? 'idle'
      : `p-${puzzleIndex}`;

  return (
    <div
      ref={frameRef}
      className={`board-frame${isWaiting ? ' waiting-dim' : ''}${!isInteractive ? ' locked' : ''}`}
    >
      <Chessboard
        key={boardKey}
        id="mate-duel-board"
        position={displayFen}
        boardWidth={boardWidth}
        boardOrientation={orientation}
        arePiecesDraggable={isInteractive}
        autoPromoteToQueen={false}
        onPromotionCheck={() => false}
        onPieceDrop={handlePieceDrop}
        onSquareClick={handleSquareClick}
        customSquareStyles={customSquareStyles}
        customArrows={customArrows}
        customLightSquareStyle={{
          backgroundColor: activeBoardTheme.light,
        }}
        customDarkSquareStyle={{
          backgroundColor: activeBoardTheme.dark,
        }}
        animationDuration={140}
      />

      {phase === 'queuing' ? (
        <div className="board-overlay" aria-live="polite">
          <div className="waiting-chip">
            <span className="pulse-dot" />
            <span>
              Finding opponent… <span className="tabular">{waitSeconds}s</span>
            </span>
          </div>
        </div>
      ) : null}

      {!isReviewing &&
      (phase === 'submitted' || phase === 'intermission') &&
      immediateSolution &&
      (puzzleOutcome?.myResult || moveAck) ? (
        <div className="board-banner" aria-live="polite">
          <div
            className={`round-toast ${
              myPuzzleStatus === 'correct' ? 'correct' : 'missed'
            }`}
          >
            <span className="tabular">
              {myPuzzleStatus === 'correct'
                ? `+${puzzleOutcome?.myResult?.points ?? moveAck?.points ?? 0} pts`
                : myPuzzleStatus === 'timeout'
                  ? 'Time up · 0'
                  : 'Wrong · 0'}
            </span>
            <span className="toast-sep">·</span>
            <span className="toast-san">{immediateSolution}</span>
          </div>
        </div>
      ) : null}

      {pendingPromotion ? (
        <PromotionPicker
          color={sideToMove}
          onSelect={handlePromotionSelect}
          onCancel={() => setPendingPromotion(null)}
        />
      ) : null}

      {children}

      {onResizeBoard ? (
        <div
          className="board-resize-handle"
          onPointerDown={handleResizePointerDown}
          title="Drag to resize board"
          aria-label="Drag to resize board"
          role="separator"
        />
      ) : null}
    </div>
  );
}

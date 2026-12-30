import { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { Chessboard } from 'react-chessboard';
import { getBoardTheme } from '../utils/boardThemes.js';
import { countryCodeToFlag } from '../utils/country.js';
import { unlockAudio } from '../utils/sounds.js';
import { PromotionPicker } from './PromotionPicker.jsx';
import { SettingsMenu } from './SettingsMenu.jsx';

const TIME_CONTROLS = [
  { id: 'bullet', label: '1+0 Bullet', desc: 'Fast 1 min' },
  { id: 'blitz', label: '3+2 Blitz', desc: 'Classic 3 min + 2s' },
  { id: 'rapid', label: '10+0 Rapid', desc: 'Calm 10 min' },
];

function formatClock(ms) {
  const safe = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatGameOverReason(reason) {
  switch (reason) {
    case 'checkmate':
      return 'Checkmate';
    case 'timeout':
      return 'Time out';
    case 'resign':
      return 'Resignation';
    case 'agreement':
      return 'Draw agreed';
    case 'stalemate':
      return 'Stalemate';
    case 'insufficient_material':
      return 'Insufficient material';
    case 'repetition':
      return 'Threefold repetition';
    case 'fifty_move':
      return '50-move rule';
    case 'opponent_disconnected':
      return 'Opponent left';
    case 'disconnect':
      return 'Forfeit';
    default:
      return '';
  }
}

function groupMovePairs(moves) {
  const rows = [];
  for (let i = 0; i < moves.length; i += 2) {
    rows.push({
      moveNumber: moves[i].moveNumber,
      white: moves[i],
      black: moves[i + 1] || null,
    });
  }
  return rows;
}

function findCheckedKingSquare(fen) {
  try {
    const chess = new Chess(fen);
    if (!chess.isCheck()) return null;
    const turn = chess.turn();
    const board = chess.board();
    for (let r = 0; r < 8; r += 1) {
      for (let c = 0; c < 8; c += 1) {
        const piece = board[r][c];
        if (piece && piece.type === 'k' && piece.color === turn) {
          return `${String.fromCharCode(97 + c)}${8 - r}`;
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function LiveChessView({
  live,
  brandNode,
  theme,
  onToggleTheme,
  boardTheme,
  onSelectBoardTheme,
  soundEnabled,
  onToggleSound,
  onBackToDuel,
  onReviewPgn,
  effectiveBoardSize,
}) {
  const {
    connected,
    phase,
    timeControl,
    setTimeControl,
    timeControlLabel,
    rating,
    country,
    myColor,
    fen,
    turn,
    lastMove,
    moves,
    inCheck,
    whiteMs,
    blackMs,
    opponentRating,
    opponentCountry,
    drawOfferIncoming,
    drawOfferSent,
    gameOver,
    waitSeconds,
    joinQueue,
    leaveQueue,
    submitMove,
    resign,
    offerDraw,
    respondDraw,
  } = live;

  const frameRef = useRef(null);
  const moveListRef = useRef(null);
  const [boardWidth, setBoardWidth] = useState(560);
  const [selectedSquare, setSelectedSquare] = useState(null);
  const [pendingPromotion, setPendingPromotion] = useState(null);
  const [confirmResign, setConfirmResign] = useState(false);

  const activeBoardTheme = getBoardTheme(boardTheme);
  const orientation = myColor === 'b' ? 'black' : 'white';
  const isMyTurn = phase === 'playing' && myColor && turn === myColor;

  useEffect(() => {
    const el = frameRef.current;
    if (!el) return undefined;
    const update = () => {
      const w = Math.floor(el.clientWidth);
      if (w > 0) setBoardWidth(w);
    };
    update();
    const obs = new ResizeObserver(update);
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    setSelectedSquare(null);
    setPendingPromotion(null);
    if (phase !== 'playing') setConfirmResign(false);
  }, [fen, phase]);

  useEffect(() => {
    if (moveListRef.current) {
      moveListRef.current.scrollTop = moveListRef.current.scrollHeight;
    }
  }, [moves.length]);

  const legalTargets = useMemo(() => {
    if (!isMyTurn || !selectedSquare) return [];
    try {
      const chess = new Chess(fen);
      return chess.moves({ square: selectedSquare, verbose: true });
    } catch {
      return [];
    }
  }, [isMyTurn, selectedSquare, fen]);

  const checkedKingSq = useMemo(() => (inCheck ? findCheckedKingSquare(fen) : null), [inCheck, fen]);

  const customSquareStyles = useMemo(() => {
    const styles = {};
    if (lastMove) {
      styles[lastMove.from] = { backgroundColor: 'rgba(197, 146, 71, 0.28)' };
      styles[lastMove.to] = { backgroundColor: 'rgba(197, 146, 71, 0.42)' };
    }
    if (checkedKingSq) {
      styles[checkedKingSq] = {
        background:
          'radial-gradient(circle, rgba(212, 70, 58, 0.85) 0%, rgba(212, 70, 58, 0.35) 55%, rgba(212, 70, 58, 0) 75%)',
      };
    }
    if (isMyTurn && selectedSquare) {
      styles[selectedSquare] = { backgroundColor: 'rgba(197, 146, 71, 0.48)' };
      for (const m of legalTargets) {
        styles[m.to] = m.captured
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
    return styles;
  }, [lastMove, checkedKingSq, isMyTurn, selectedSquare, legalTargets]);

  const attemptMove = (from, to, promotion = null) => {
    if (!isMyTurn || phase !== 'playing') return false;
    try {
      const chess = new Chess(fen);
      const candidates = chess.moves({ square: from, verbose: true }).filter((m) => m.to === to);
      if (candidates.length === 0) return false;
      const isPromo = candidates.some((m) => Boolean(m.promotion));
      if (isPromo && !promotion) {
        setSelectedSquare(null);
        setPendingPromotion({ from, to });
        return false;
      }
      unlockAudio();
      setSelectedSquare(null);
      setPendingPromotion(null);
      submitMove({ from, to, promotion: promotion || undefined });
      return true;
    } catch {
      return false;
    }
  };

  const handleSquareClick = (sq) => {
    if (!isMyTurn) return;
    if (selectedSquare === sq) {
      setSelectedSquare(null);
      return;
    }
    if (selectedSquare) {
      if (attemptMove(selectedSquare, sq)) return;
    }
    try {
      const chess = new Chess(fen);
      const piece = chess.get(sq);
      if (piece && piece.color === myColor) setSelectedSquare(sq);
      else setSelectedSquare(null);
    } catch {
      setSelectedSquare(null);
    }
  };

  const myClockMs = myColor === 'b' ? blackMs : whiteMs;
  const oppClockMs = myColor === 'b' ? whiteMs : blackMs;
  const oppFlag = countryCodeToFlag(opponentCountry);
  const myFlag = countryCodeToFlag(country);
  const moveRows = useMemo(() => groupMovePairs(moves), [moves]);
  const liveBoardSize = Math.max(320, Math.min(effectiveBoardSize - 40, 720));

  const lobbyCard = (
    <div className="rail-card live-lobby-card">
      <h2 className="rail-heading">Play Strangers</h2>
      <div className="live-tc-list" role="radiogroup" aria-label="Time control">
        {TIME_CONTROLS.map((tc) => (
          <button
            key={tc.id}
            type="button"
            role="radio"
            aria-checked={timeControl === tc.id}
            className={`live-tc-btn${timeControl === tc.id ? ' active' : ''}`}
            onClick={() => setTimeControl(tc.id)}
            disabled={phase === 'queuing'}
          >
            <span className="live-tc-label">{tc.label}</span>
            <span className="live-tc-desc">{tc.desc}</span>
          </button>
        ))}
      </div>
      <div className="live-rating-row">
        <span>Your live rating</span>
        <strong className="tabular">{rating}</strong>
      </div>
    </div>
  );

  const playerBarTop = (
    <div className={`player-bar live-bar${phase === 'playing' && !isMyTurn ? ' active-turn' : ''}`}>
      <div className="player-meta">
        <div className="avatar">
          {oppFlag ? <span className="flag-glyph">{oppFlag}</span> : <span aria-hidden="true">♟</span>}
        </div>
        <div className="player-identity">
          <span className={`player-name${phase === 'idle' || phase === 'queuing' ? ' muted' : ''}`}>
            {phase === 'queuing' ? 'Searching...' : 'Opponent'}
          </span>
          <div className="player-submeta tabular">
            <span>{opponentRating ?? (phase === 'queuing' ? `${waitSeconds}s in queue` : timeControlLabel)}</span>
          </div>
        </div>
      </div>
      <div
        className={`live-clock tabular${phase === 'playing' && !isMyTurn ? ' running' : ''}${
          phase === 'playing' && oppClockMs <= 20_000 ? ' low' : ''
        }`}
      >
        {phase === 'idle' || phase === 'queuing' ? '--:--' : formatClock(oppClockMs)}
      </div>
    </div>
  );

  const playerBarBottom = (
    <div className={`player-bar live-bar${isMyTurn ? ' active-turn' : ''}`}>
      <div className="player-meta">
        <div className="avatar self">
          {myFlag ? <span className="flag-glyph">{myFlag}</span> : <span aria-hidden="true">♙</span>}
        </div>
        <div className="player-identity">
          <span className="player-name">You</span>
          <div className="player-submeta tabular">
            <span>{rating}</span>
            {myColor ? (
              <>
                <span className="meta-dot" aria-hidden="true">·</span>
                <span>{myColor === 'w' ? 'White' : 'Black'}</span>
              </>
            ) : null}
          </div>
        </div>
      </div>
      <div
        className={`live-clock tabular${isMyTurn ? ' running' : ''}${
          phase === 'playing' && myClockMs <= 20_000 ? ' low' : ''
        }`}
      >
        {phase === 'idle' || phase === 'queuing' ? '--:--' : formatClock(myClockMs)}
      </div>
    </div>
  );

  const rightPanelContent = (
    <section className="action-panel">
      {phase === 'idle' ? (
        <>
          <button
            type="button"
            className="primary-btn"
            onClick={() => {
              unlockAudio();
              joinQueue();
            }}
            disabled={!connected}
          >
            Find Opponent
          </button>
          <button type="button" className="primary-btn secondary" onClick={onBackToDuel}>
            Back to Duel
          </button>
          {!connected ? <div className="subtle-error">Connecting to game server...</div> : null}
        </>
      ) : null}

      {phase === 'queuing' ? (
        <>
          <div className="prompt-strip">
            <span className="prompt-main">Waiting for a stranger ({timeControlLabel})</span>
            <span className="strip-tail tabular">{waitSeconds}s</span>
          </div>
          <button type="button" className="primary-btn secondary" onClick={leaveQueue}>
            Cancel Search
          </button>
        </>
      ) : null}

      {phase === 'playing' ? (
        <>
          <div className="prompt-strip">
            <span className="prompt-main">
              {inCheck ? (isMyTurn ? 'Check! Your move' : 'Check!') : isMyTurn ? 'Your turn' : "Opponent's turn"}
            </span>
            <span className="strip-tail">{timeControlLabel}</span>
          </div>

          {drawOfferIncoming ? (
            <div className="rail-card live-draw-banner">
              <div className="live-draw-text">Opponent offered a draw</div>
              <div className="live-draw-actions">
                <button type="button" className="primary-btn" onClick={() => respondDraw(true)}>
                  Accept
                </button>
                <button type="button" className="primary-btn secondary" onClick={() => respondDraw(false)}>
                  Decline
                </button>
              </div>
            </div>
          ) : null}

          <div className="rail-card rev-movelist-card">
            <h2 className="rail-heading">Moves</h2>
            <div ref={moveListRef} className="rev-movelist live-movelist">
              {moveRows.length === 0 ? (
                <div className="rev-hint">Waiting for the opening move...</div>
              ) : (
                moveRows.map((row) => (
                  <div key={row.moveNumber} className="rev-move-row">
                    <span className="rev-move-num tabular">{row.moveNumber}.</span>
                    <span className="live-move-cell">{row.white.san}</span>
                    <span className="live-move-cell">{row.black ? row.black.san : ''}</span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="live-game-actions">
            <button
              type="button"
              className="primary-btn secondary"
              onClick={offerDraw}
              disabled={drawOfferSent || drawOfferIncoming}
            >
              {drawOfferSent ? 'Draw Offered' : 'Offer Draw'}
            </button>
            {confirmResign ? (
              <button
                type="button"
                className="primary-btn live-resign-confirm"
                onClick={resign}
              >
                Confirm Resign
              </button>
            ) : (
              <button
                type="button"
                className="primary-btn secondary"
                onClick={() => setConfirmResign(true)}
              >
                Resign
              </button>
            )}
          </div>
        </>
      ) : null}

      {phase === 'ended' && gameOver ? (
        <>
          <div className={`result-card ${gameOver.result}`}>
            <div className="result-top">
              <div className="result-info">
                <div className="result-title-row">
                  <span className="result-outcome">
                    {gameOver.result === 'win' ? 'Win' : gameOver.result === 'draw' ? 'Draw' : 'Loss'}
                  </span>
                  <span className="result-reason">{formatGameOverReason(gameOver.reason)}</span>
                </div>
                <div className="result-score tabular">
                  {moves.length} {moves.length === 1 ? 'ply' : 'plies'} · {timeControlLabel}
                </div>
              </div>
              <div className="result-rating tabular">
                <span className="rating-transition">
                  {gameOver.previousRating} → {gameOver.newRating}
                </span>
                <span
                  className={`rating-delta ${
                    gameOver.delta > 0 ? 'positive' : gameOver.delta < 0 ? 'negative' : 'neutral'
                  }`}
                >
                  ({gameOver.delta >= 0 ? `+${gameOver.delta}` : gameOver.delta})
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            className="primary-btn"
            onClick={() => {
              unlockAudio();
              joinQueue();
            }}
            disabled={!connected}
          >
            New Opponent
          </button>
          {gameOver.pgn ? (
            <button
              type="button"
              className="primary-btn secondary"
              onClick={() => onReviewPgn(gameOver.pgn)}
            >
              Review This Game
            </button>
          ) : null}
          <button type="button" className="primary-btn secondary" onClick={onBackToDuel}>
            Back to Duel
          </button>
        </>
      ) : null}
    </section>
  );

  return (
    <main className="app-shell">
      <div className="desktop-layout">
        {/* Left rail */}
        <aside className="side-rail left-rail" aria-label="Live chess controls">
          <div className="rail-brand-row">
            {brandNode}
            <SettingsMenu
              theme={theme}
              onToggleTheme={onToggleTheme}
              boardTheme={boardTheme}
              onSelectBoardTheme={onSelectBoardTheme}
              soundEnabled={soundEnabled}
              onToggleSound={onToggleSound}
              align="left"
            />
          </div>

          {lobbyCard}

          <div className="rail-spacer" />

          <button type="button" className="history-rail-btn" onClick={onBackToDuel}>
            Back to Duel
          </button>
        </aside>

        {/* Center stage */}
        <div className="center-stage">
          <div className="mobile-only mobile-header">
            <header className="header">
              {brandNode}
              <div className="header-right">
                <button type="button" className="history-toggle" onClick={onBackToDuel}>
                  Duel
                </button>
                <SettingsMenu
                  theme={theme}
                  onToggleTheme={onToggleTheme}
                  boardTheme={boardTheme}
                  onSelectBoardTheme={onSelectBoardTheme}
                  soundEnabled={soundEnabled}
                  onToggleSound={onToggleSound}
                  align="right"
                />
              </div>
            </header>
            {phase === 'idle' || phase === 'queuing' ? lobbyCard : null}
            {playerBarTop}
          </div>

          <div
            ref={frameRef}
            className={`board-frame${phase !== 'playing' ? ' waiting-dim locked' : !isMyTurn ? ' locked' : ''}`}
            style={{ width: `${liveBoardSize}px`, maxWidth: '100%' }}
          >
            <Chessboard
              key={`live-${phase}-${myColor || 'w'}`}
              id="mate-duel-live-board"
              position={fen}
              boardWidth={boardWidth}
              boardOrientation={orientation}
              arePiecesDraggable={Boolean(isMyTurn)}
              autoPromoteToQueen={false}
              onPromotionCheck={() => false}
              onPieceDrop={(src, dst) => attemptMove(src, dst)}
              onSquareClick={handleSquareClick}
              customSquareStyles={customSquareStyles}
              customLightSquareStyle={{ backgroundColor: activeBoardTheme.light }}
              customDarkSquareStyle={{ backgroundColor: activeBoardTheme.dark }}
              animationDuration={120}
            />

            {phase === 'queuing' ? (
              <div className="board-overlay">
                <div className="waiting-chip">
                  <span className="pulse-dot" />
                  <span>Searching {timeControlLabel}... {waitSeconds}s</span>
                </div>
              </div>
            ) : null}

            {pendingPromotion ? (
              <PromotionPicker
                color={myColor || 'w'}
                onSelect={(piece) => {
                  const { from, to } = pendingPromotion;
                  setPendingPromotion(null);
                  attemptMove(from, to, piece);
                }}
                onCancel={() => setPendingPromotion(null)}
              />
            ) : null}
          </div>

          <div className="mobile-only mobile-footer">
            {playerBarBottom}
            {rightPanelContent}
          </div>
        </div>

        {/* Right rail */}
        <aside className="side-rail right-rail" aria-label="Live match panel">
          <div className="right-top-group">{playerBarTop}</div>
          {rightPanelContent}
          <div className="rail-spacer" />
          <div className="right-bottom-group">{playerBarBottom}</div>
        </aside>
      </div>
    </main>
  );
}

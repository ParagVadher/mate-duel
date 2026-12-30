import { useEffect, useMemo, useRef, useState } from 'react';
import { Chessboard } from 'react-chessboard';
import {
  CLASSIFICATION_META,
  evalToBarPercent,
  formatEval,
} from '../review/classifyMove.js';
import { getBoardTheme } from '../utils/boardThemes.js';
import { EvalGraph } from './EvalGraph.jsx';
import { ReviewBadge, ReviewLegendRows } from './ReviewBadge.jsx';
import { SettingsMenu } from './SettingsMenu.jsx';

const STARTING_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

function parseUci(uci) {
  if (typeof uci !== 'string' || uci.length < 4) return null;
  return { from: uci.slice(0, 2), to: uci.slice(2, 4) };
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

export function ReviewView({
  review,
  brandNode,
  theme,
  onToggleTheme,
  boardTheme,
  onSelectBoardTheme,
  soundEnabled,
  onToggleSound,
  onBackToDuel,
  effectiveBoardSize,
}) {
  const {
    input,
    setInput,
    depth,
    setDepth,
    status,
    error,
    game,
    opening,
    moves,
    evalTimeline,
    progress,
    summary,
    currentPly,
    setCurrentPly,
    flipped,
    setFlipped,
    startReview,
    loadSampleAndAnalyze,
    cancelAnalysis,
    resetReview,
    exportJson,
  } = review;

  const [isPlaying, setIsPlaying] = useState(false);
  const [boardWidth, setBoardWidth] = useState(560);
  const boardWrapRef = useRef(null);
  const moveListRef = useRef(null);

  const activeTheme = getBoardTheme(boardTheme);
  const hasGame = Boolean(game);
  const totalPlies = game?.plies?.length || 0;
  const activeMove = currentPly > 0 ? moves[currentPly - 1] || null : null;

  const displayFen = useMemo(() => {
    if (!game) return STARTING_FEN;
    if (currentPly <= 0) return game.initialFen;
    return game.plies[currentPly - 1]?.fenAfter || game.initialFen;
  }, [game, currentPly]);

  const currentWhiteEval = useMemo(() => {
    if (!evalTimeline.length) return { type: 'cp', value: 0 };
    return evalTimeline[Math.min(currentPly, evalTimeline.length - 1)] || { type: 'cp', value: 0 };
  }, [evalTimeline, currentPly]);

  const barPctWhite = evalToBarPercent(currentWhiteEval);
  const evalText = formatEval(currentWhiteEval);

  // Measure actual board container cleanly so labels never clip.
  useEffect(() => {
    const el = boardWrapRef.current;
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

  // Auto-play playback timer.
  useEffect(() => {
    if (!isPlaying || !hasGame) return undefined;
    if (currentPly >= totalPlies) {
      setIsPlaying(false);
      return undefined;
    }
    const t = setTimeout(() => {
      setCurrentPly((p) => Math.min(totalPlies, p + 1));
    }, 850);
    return () => clearTimeout(t);
  }, [isPlaying, currentPly, totalPlies, hasGame, setCurrentPly]);

  // Keyboard navigation (Left / Right / Home / End / F).
  useEffect(() => {
    if (!hasGame) return undefined;
    const onKey = (e) => {
      if (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') {
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setIsPlaying(false);
        setCurrentPly((p) => Math.max(0, p - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setIsPlaying(false);
        setCurrentPly((p) => Math.min(totalPlies, p + 1));
      } else if (e.key === 'Home') {
        e.preventDefault();
        setIsPlaying(false);
        setCurrentPly(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        setIsPlaying(false);
        setCurrentPly(totalPlies);
      } else if (e.key.toLowerCase() === 'f') {
        setFlipped((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hasGame, totalPlies, setCurrentPly, setFlipped]);

  // Auto-scroll active move into view in move list.
  useEffect(() => {
    const el = moveListRef.current?.querySelector(`[data-ply="${currentPly}"]`);
    if (el) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [currentPly]);

  const customSquareStyles = useMemo(() => {
    if (!activeMove) return {};
    const cls = activeMove.classification;
    const tint =
      cls === 'blunder'
        ? 'rgba(201, 64, 56, 0.42)'
        : cls === 'mistake' || cls === 'miss'
          ? 'rgba(212, 125, 59, 0.4)'
          : cls === 'brilliant'
            ? 'rgba(45, 157, 154, 0.38)'
            : cls === 'great'
              ? 'rgba(76, 130, 184, 0.38)'
              : 'rgba(197, 146, 71, 0.32)';
    return {
      [activeMove.from]: { backgroundColor: 'rgba(197, 146, 71, 0.25)' },
      [activeMove.to]: { backgroundColor: tint },
    };
  }, [activeMove]);

  const customArrows = useMemo(() => {
    if (!activeMove || !activeMove.bestMoveUci) return [];
    const cls = activeMove.classification;
    const showBetter =
      cls === 'inaccuracy' || cls === 'mistake' || cls === 'blunder' || cls === 'miss';
    if (!showBetter || activeMove.bestMoveUci === activeMove.uci) return [];
    const arrow = parseUci(activeMove.bestMoveUci);
    if (!arrow) return [];
    return [[arrow.from, arrow.to, 'rgba(126, 169, 97, 0.9)']];
  }, [activeMove]);

  const moveRows = useMemo(() => groupMovePairs(moves), [moves]);
  const pctDone = progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0;
  const reviewBoardSize = Math.max(320, Math.min(effectiveBoardSize - 32, 700));
  const activeMeta = activeMove?.classification ? CLASSIFICATION_META[activeMove.classification] : null;

  const settingsNode = (
    <SettingsMenu
      theme={theme}
      onToggleTheme={onToggleTheme}
      boardTheme={boardTheme}
      onSelectBoardTheme={onSelectBoardTheme}
      soundEnabled={soundEnabled}
      onToggleSound={onToggleSound}
      align="left"
    />
  );

  const renderImportCard = (idSuffix) => (
    <div className="rail-card rev-input-card">
      <h2 className="rail-heading">Game Review</h2>
      <p className="rev-hint">
        Paste a raw PGN or a public Lichess or Chess.com game URL. Analysis runs locally in your browser with Stockfish.
      </p>
      <textarea
        className="rev-textarea"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        placeholder={'[Event "..."]\n1. e4 e5 2. Nf3 Nc6...\n\nor https://lichess.org/xxxxxxxx'}
        rows={7}
        aria-label="PGN or game URL"
      />
      <div className="rev-depth-row">
        <label htmlFor={`review-depth-${idSuffix}`} className="rev-depth-label">
          Engine depth
        </label>
        <select
          id={`review-depth-${idSuffix}`}
          className="rev-select"
          value={depth}
          onChange={(e) => setDepth(Number(e.target.value))}
        >
          <option value={10}>Depth 10 (Fast)</option>
          <option value={12}>Depth 12 (Balanced)</option>
          <option value={14}>Depth 14 (Standard)</option>
          <option value={16}>Depth 16 (Deep)</option>
          <option value={18}>Depth 18 (Deepest)</option>
        </select>
      </div>
      {error ? <div className="rev-error" role="alert">{error}</div> : null}
      <button
        type="button"
        className="primary-btn"
        onClick={() => startReview()}
        disabled={status === 'importing' || status === 'analyzing'}
      >
        {status === 'importing' ? 'Importing...' : status === 'analyzing' ? 'Analyzing...' : 'Analyze Game'}
      </button>
      <button
        type="button"
        className="primary-btn secondary"
        onClick={loadSampleAndAnalyze}
        disabled={status === 'importing' || status === 'analyzing'}
      >
        Try Sample Game
      </button>
    </div>
  );

  const hasWhiteScored = moves.some((m) => m.color === 'w' && m.classification);
  const hasBlackScored = moves.some((m) => m.color === 'b' && m.classification);
  const whiteLeads = hasWhiteScored && hasBlackScored && summary.white.accuracy > summary.black.accuracy;
  const blackLeads = hasWhiteScored && hasBlackScored && summary.black.accuracy > summary.white.accuracy;

  const summaryLeftNode = hasGame ? (
    <>
      <div className="rail-card rev-summary-card">
        <div className="rev-acc-grid">
          <div className={`rev-acc-card${whiteLeads ? ' leading' : ''}`}>
            <div className="rev-acc-top">
              <span className="side-swatch white" />
              <span className="rev-player-name" title={game.headers.white}>{game.headers.white}</span>
            </div>
            <div className="rev-acc-value-row">
              <span className="rev-acc-num tabular">
                {hasWhiteScored ? `${summary.white.accuracy.toFixed(1)}%` : '...'}
              </span>
              {game.headers.whiteElo ? (
                <span className="rev-player-elo tabular">{game.headers.whiteElo}</span>
              ) : null}
            </div>
            <div className="rev-acc-bar">
              <div
                className="rev-acc-bar-fill white"
                style={{ width: hasWhiteScored ? `${summary.white.accuracy}%` : '0%' }}
              />
            </div>
          </div>

          <div className={`rev-acc-card${blackLeads ? ' leading' : ''}`}>
            <div className="rev-acc-top">
              <span className="side-swatch black" />
              <span className="rev-player-name" title={game.headers.black}>{game.headers.black}</span>
            </div>
            <div className="rev-acc-value-row">
              <span className="rev-acc-num tabular">
                {hasBlackScored ? `${summary.black.accuracy.toFixed(1)}%` : '...'}
              </span>
              {game.headers.blackElo ? (
                <span className="rev-player-elo tabular">{game.headers.blackElo}</span>
              ) : null}
            </div>
            <div className="rev-acc-bar">
              <div
                className="rev-acc-bar-fill black"
                style={{ width: hasBlackScored ? `${summary.black.accuracy}%` : '0%' }}
              />
            </div>
          </div>
        </div>

        {status === 'analyzing' ? (
          <div className="rev-progress-wrap">
            <div className="rev-progress-track">
              <div className="rev-progress-fill" style={{ width: `${pctDone}%` }} />
            </div>
            <div className="rev-progress-meta tabular">
              <span>Analyzing {progress.current}/{progress.total}</span>
              <button type="button" className="rev-inline-btn" onClick={cancelAnalysis}>
                Stop
              </button>
            </div>
          </div>
        ) : null}

        <EvalGraph
          evalTimeline={evalTimeline}
          moves={moves}
          currentPly={currentPly}
          onSelectPly={(ply) => {
            setIsPlaying(false);
            setCurrentPly(ply);
          }}
        />

        <ReviewLegendRows summary={summary} />
      </div>

      <div className="rev-left-actions">
        <button type="button" className="history-rail-btn" onClick={resetReview}>
          New PGN
        </button>
        <button
          type="button"
          className="history-rail-btn"
          onClick={exportJson}
          disabled={moves.every((m) => !m.classification)}
        >
          Export JSON
        </button>
      </div>
    </>
  ) : null;

  const rightDetailNode = hasGame ? (
    <>
      <div className="rail-card rev-active-card">
        <div className="rev-active-head">
          <div className="rev-active-title">
            {activeMove ? (
              <>
                <ReviewBadge type={activeMove.classification} size="md" />
                <span className="rev-active-san">
                  {activeMove.moveNumber}
                  {activeMove.color === 'b' ? '...' : '.'} {activeMove.san}
                </span>
              </>
            ) : (
              <span className="rev-active-san">Starting Position</span>
            )}
          </div>
          <span className="rev-eval-pill tabular">{evalText}</span>
        </div>

        {activeMove ? (
          <>
            <div className="rev-active-class">
              {activeMeta ? activeMeta.label : 'Queued for Stockfish'}
              {activeMove.classification && activeMove.expectedPointsLost > 0 ? (
                <span className="rev-ep-loss tabular">
                  {' · '}-{(activeMove.expectedPointsLost * 100).toFixed(1)}% win prob
                </span>
              ) : null}
            </div>
            <p className="rev-explanation">{activeMove.explanation}</p>
            {activeMove.bestMove &&
            activeMove.bestMoveUci &&
            activeMove.bestMoveUci !== activeMove.uci &&
            activeMove.classification !== 'book' &&
            activeMove.classification !== 'forced' ? (
              <div className="rev-best-line">
                Best move: <strong>{activeMove.bestMove}</strong>
              </div>
            ) : null}
          </>
        ) : (
          <p className="rev-explanation">
            {opening
              ? `${opening.name}${opening.eco ? ` (${opening.eco})` : ''}. Use arrow keys or click any move to step through the review.`
              : 'Use arrow keys or click any move to inspect Stockfish evaluations.'}
          </p>
        )}
      </div>

      <div className="rail-card rev-movelist-card">
        <div className="rev-movelist-head">
          <h2 className="rail-heading">Moves</h2>
          {opening ? <span className="rev-opening-tag">{opening.eco || opening.name}</span> : null}
        </div>
        <div ref={moveListRef} className="rev-movelist" role="list" aria-label="Game moves">
          {moveRows.map((row) => (
            <div key={row.moveNumber} className="rev-move-row">
              <span className="rev-move-num tabular">{row.moveNumber}.</span>
              <button
                type="button"
                data-ply={row.white.ply}
                className={`rev-move-btn${currentPly === row.white.ply ? ' active' : ''}`}
                onClick={() => {
                  setIsPlaying(false);
                  setCurrentPly(row.white.ply);
                }}
              >
                <span>{row.white.san}</span>
                <ReviewBadge type={row.white.classification} size="xs" />
              </button>
              {row.black ? (
                <button
                  type="button"
                  data-ply={row.black.ply}
                  className={`rev-move-btn${currentPly === row.black.ply ? ' active' : ''}`}
                  onClick={() => {
                    setIsPlaying(false);
                    setCurrentPly(row.black.ply);
                  }}
                >
                  <span>{row.black.san}</span>
                  <ReviewBadge type={row.black.classification} size="xs" />
                </button>
              ) : (
                <span className="rev-move-empty" />
              )}
            </div>
          ))}
        </div>
      </div>
    </>
  ) : (
    <div className="rail-card">
      <h2 className="rail-heading">Classification System</h2>
      <div className="rev-info-list">
        <div className="rev-info-item"><ReviewBadge type="brilliant" size="xs" /> <span>Brilliant: strong sacrifice</span></div>
        <div className="rev-info-item"><ReviewBadge type="great" size="xs" /> <span>Great: only good move or save</span></div>
        <div className="rev-info-item"><ReviewBadge type="best" size="xs" /> <span>Best: top Stockfish choice</span></div>
        <div className="rev-info-item"><ReviewBadge type="excellent" size="xs" /> <span>Excellent: up to 2% win drop</span></div>
        <div className="rev-info-item"><ReviewBadge type="good" size="xs" /> <span>Good: up to 5% win drop</span></div>
        <div className="rev-info-item"><ReviewBadge type="inaccuracy" size="xs" /> <span>Inaccuracy: 5% to 10% drop</span></div>
        <div className="rev-info-item"><ReviewBadge type="mistake" size="xs" /> <span>Mistake: 10% to 20% drop</span></div>
        <div className="rev-info-item"><ReviewBadge type="miss" size="xs" /> <span>Miss: unpunished opponent error</span></div>
        <div className="rev-info-item"><ReviewBadge type="blunder" size="xs" /> <span>Blunder: over 20% win drop</span></div>
        <div className="rev-info-item"><ReviewBadge type="book" size="xs" /> <span>Book: known opening theory</span></div>
        <div className="rev-info-item"><ReviewBadge type="forced" size="xs" /> <span>Forced: only legal move</span></div>
      </div>
    </div>
  );

  const controlsBar = (
    <div className="rev-controls" style={{ width: `${reviewBoardSize + 28}px`, maxWidth: '100%' }}>
      <button
        type="button"
        className="rev-ctrl-btn"
        onClick={() => { setIsPlaying(false); setCurrentPly(0); }}
        disabled={!hasGame || currentPly === 0}
        aria-label="Start"
      >
        |&lt;
      </button>
      <button
        type="button"
        className="rev-ctrl-btn"
        onClick={() => { setIsPlaying(false); setCurrentPly((p) => Math.max(0, p - 1)); }}
        disabled={!hasGame || currentPly === 0}
        aria-label="Previous move"
      >
        &lt;
      </button>
      <button
        type="button"
        className="rev-ctrl-btn rev-ctrl-main"
        onClick={() => setIsPlaying((v) => !v)}
        disabled={!hasGame || totalPlies === 0}
        aria-label={isPlaying ? 'Pause' : 'Play'}
      >
        {isPlaying ? 'Pause' : 'Play'}
      </button>
      <button
        type="button"
        className="rev-ctrl-btn"
        onClick={() => { setIsPlaying(false); setCurrentPly((p) => Math.min(totalPlies, p + 1)); }}
        disabled={!hasGame || currentPly >= totalPlies}
        aria-label="Next move"
      >
        &gt;
      </button>
      <button
        type="button"
        className="rev-ctrl-btn"
        onClick={() => { setIsPlaying(false); setCurrentPly(totalPlies); }}
        disabled={!hasGame || currentPly >= totalPlies}
        aria-label="End"
      >
        &gt;|
      </button>
      <button
        type="button"
        className="rev-ctrl-btn"
        onClick={() => setFlipped((v) => !v)}
        aria-label="Flip board"
      >
        Flip
      </button>
    </div>
  );

  return (
    <main className="app-shell">
      <div className="desktop-layout review-layout">
        {/* Left rail (desktop) */}
        <aside className="side-rail left-rail rev-left-rail" aria-label="Game review input and summary">
          <div className="rail-brand-row">
            {brandNode}
            {settingsNode}
          </div>

          {hasGame ? summaryLeftNode : renderImportCard('desktop')}

          <div className="rail-spacer" />

          <button type="button" className="primary-btn secondary" onClick={onBackToDuel}>
            Back to Duel
          </button>
        </aside>

        {/* Center stage: Eval bar + Board + Controls */}
        <div className="center-stage rev-center-stage">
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
            {hasGame ? summaryLeftNode : renderImportCard('mobile')}
          </div>

          <div className="rev-board-row">
            {/* Vertical evaluation bar */}
            <div className="eval-bar" aria-label={`Evaluation ${evalText}`}>
              <div
                className={`eval-bar-fill${flipped ? ' flipped' : ''}`}
                style={{ height: `${barPctWhite}%` }}
              />
              <span
                className={`eval-bar-label tabular${
                  (flipped ? barPctWhite < 50 : barPctWhite >= 50) ? ' bottom-dark' : ' top-light'
                }`}
              >
                {evalText}
              </span>
            </div>

            <div
              ref={boardWrapRef}
              className="board-frame rev-board-frame"
              style={{ width: `${reviewBoardSize}px`, maxWidth: 'calc(100vw - 54px)' }}
            >
              <Chessboard
                key={`rev-${currentPly}-${flipped ? 'b' : 'w'}`}
                id="mate-duel-review-board"
                position={displayFen}
                boardWidth={boardWidth}
                boardOrientation={flipped ? 'black' : 'white'}
                arePiecesDraggable={false}
                customSquareStyles={customSquareStyles}
                customArrows={customArrows}
                customLightSquareStyle={{ backgroundColor: activeTheme.light }}
                customDarkSquareStyle={{ backgroundColor: activeTheme.dark }}
                animationDuration={0}
              />
            </div>
          </div>

          {controlsBar}

          <div className="mobile-only mobile-footer">{rightDetailNode}</div>
        </div>

        {/* Right rail (desktop): Move analysis + move list */}
        <aside className="side-rail right-rail rev-right-rail" aria-label="Move analysis and move list">
          {rightDetailNode}
        </aside>
      </div>
    </main>
  );
}

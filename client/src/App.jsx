import { useEffect, useState } from 'react';
import { ChessBoardView } from './components/ChessBoardView.jsx';
import { PlayerBar } from './components/PlayerBar.jsx';
import { useGameSocket } from './hooks/useGameSocket.js';
import { countryCodeToFlag } from './utils/country.js';
import { formatRelativeTime } from './utils/historyStorage.js';

function formatMatchReason(result, reason) {
  switch (reason) {
    case 'higher_score':
      return 'Higher score';
    case 'lower_score':
      return 'Outscored';
    case 'tie':
      return 'Tied score';
    case 'opponent_disconnected':
      return 'Opponent left';
    case 'disconnect':
      return 'Forfeit';
    default:
      return result === 'win' ? 'Victory' : result === 'draw' ? 'Draw' : 'Defeat';
  }
}

function firstSanMove(solution) {
  if (!solution || typeof solution !== 'string') return '';
  return solution.split(' ')[0] || '';
}

function pickInitialReviewIndex(history) {
  if (!Array.isArray(history) || history.length === 0) return null;
  const firstMissed = history.findIndex((item) => item.myStatus !== 'correct');
  return firstMissed !== -1 ? firstMissed : 0;
}

const BOARD_SIZE_STORAGE_KEY = 'mate_duel_board_size';
const MIN_BOARD_SIZE = 320;
const MAX_BOARD_SIZE = 760;

function loadSavedBoardSize() {
  try {
    const raw = Number(window.localStorage.getItem(BOARD_SIZE_STORAGE_KEY));
    if (Number.isFinite(raw) && raw >= MIN_BOARD_SIZE && raw <= MAX_BOARD_SIZE) {
      return Math.round(raw);
    }
  } catch {
    // Ignore storage errors.
  }
  return null;
}

function loadInitialTheme() {
  try {
    const saved = window.localStorage.getItem('mate_duel_theme');
    if (saved === 'light' || saved === 'dark') return saved;
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

function ThemeIcon({ theme }) {
  if (theme === 'dark') {
    return (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
      </svg>
    );
  }
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  );
}

export default function App() {
  const {
    connected,
    phase,
    rating,
    country,
    previousRating,
    initialFen,
    fen,
    mateIn,
    movesLeft,
    lastReply,
    opponentRating,
    opponentCountry,
    puzzleIndex,
    totalPuzzles,
    durationMs,
    remainingMs,
    myScore,
    opponentScore,
    opponentDone,
    submittedMove,
    moveAck,
    puzzleOutcome,
    puzzleHistory,
    roundResult,
    savedMatches,
    waitSeconds,
    joinQueue,
    leaveQueue,
    submitMove,
  } = useGameSocket();

  const [reviewMatch, setReviewMatch] = useState(null); // null = live match or idle, object = loaded from savedMatches
  const [reviewIndex, setReviewIndex] = useState(null);
  const [showHistoryDrawer, setShowHistoryDrawer] = useState(false);
  const [theme, setTheme] = useState(loadInitialTheme);
  const [boardSize, setBoardSize] = useState(loadSavedBoardSize);

  const handleResizeBoard = (nextSize) => {
    const clamped = Math.max(MIN_BOARD_SIZE, Math.min(MAX_BOARD_SIZE, Math.round(nextSize)));
    setBoardSize(clamped);
    try {
      window.localStorage.setItem(BOARD_SIZE_STORAGE_KEY, String(clamped));
    } catch {
      // Ignore storage errors.
    }
  };

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      window.localStorage.setItem('mate_duel_theme', theme);
    } catch {
      // Ignore storage errors.
    }
  }, [theme]);

  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));

  // Close drawer/review whenever a live match starts or player queues.
  useEffect(() => {
    if (phase === 'queuing' || phase === 'playing') {
      setShowHistoryDrawer(false);
      setReviewMatch(null);
      setReviewIndex(null);
    }
  }, [phase]);

  // Auto-select the first missed puzzle (or puzzle 1) when a match ends.
  useEffect(() => {
    if (phase === 'ended' && !reviewMatch && puzzleHistory.length > 0) {
      setReviewIndex(pickInitialReviewIndex(puzzleHistory));
    }
  }, [phase, reviewMatch, puzzleHistory]);

  const activeSummary = reviewMatch
    ? {
        result: reviewMatch.result,
        reason: reviewMatch.reason,
        myScore: reviewMatch.myScore,
        opponentScore: reviewMatch.opponentScore,
        opponentRating: reviewMatch.opponentRating,
        previousRating: reviewMatch.previousRating,
        newRating: reviewMatch.newRating,
        delta: reviewMatch.delta,
        history: reviewMatch.history || [],
      }
    : phase === 'ended' && roundResult
      ? {
          result: roundResult.result,
          reason: roundResult.reason,
          myScore,
          opponentScore,
          opponentRating,
          previousRating,
          newRating: roundResult.newRating,
          delta: roundResult.delta,
          history: puzzleHistory,
        }
      : null;

  const isViewingSummary = Boolean(activeSummary);
  const selectedReviewPuzzle =
    isViewingSummary && reviewIndex !== null && activeSummary.history[reviewIndex]
      ? activeSummary.history[reviewIndex]
      : null;

  const inMatch =
    !reviewMatch &&
    (phase === 'playing' ||
      phase === 'checking' ||
      phase === 'submitted' ||
      phase === 'intermission' ||
      phase === 'ended');

  const sideToMove = initialFen ? (initialFen.split(' ')[1] === 'b' ? 'black' : 'white') : null;
  const sideLabel = sideToMove === 'black' ? 'Black' : 'White';
  const reviewSideToMove = selectedReviewPuzzle?.fen
    ? selectedReviewPuzzle.fen.split(' ')[1] === 'b'
      ? 'black'
      : 'white'
    : sideToMove;

  const timerActive = !reviewMatch && (phase === 'playing' || phase === 'checking' || phase === 'submitted');
  const timerPct = timerActive
    ? Math.max(0, Math.min(100, (remainingMs / durationMs) * 100))
    : 0;
  const elapsedMs = Math.max(0, durationMs - remainingMs);
  const hintRevealed = elapsedMs >= 10000;
  const isLastTenSeconds = remainingMs <= 10000;
  const timerTone = isLastTenSeconds ? 'urgent' : 'ok';
  const remainingSeconds = Math.ceil(Math.max(0, remainingMs) / 1000);

  let opponentLabel = 'Opponent';
  let opponentMuted = true;
  let opponentRatingDisplay = opponentRating;
  let opponentCountryDisplay = inMatch ? opponentCountry : null;
  let opponentScoreDisplay = inMatch ? opponentScore : null;
  let opponentStatus = '';
  let opponentTone = 'default';

  if (reviewMatch) {
    opponentMuted = false;
    opponentRatingDisplay = reviewMatch.opponentRating;
    opponentCountryDisplay = reviewMatch.opponentCountry || null;
    opponentScoreDisplay = reviewMatch.opponentScore;
    opponentStatus =
      reviewMatch.result === 'loss' ? 'Winner' : reviewMatch.result === 'draw' ? 'Tie' : 'Defeated';
    opponentTone =
      reviewMatch.result === 'loss' ? 'win' : reviewMatch.result === 'draw' ? 'default' : 'loss';
  } else if (phase === 'idle') {
    opponentStatus = 'Waiting';
  } else if (phase === 'queuing') {
    opponentLabel = 'Searching…';
    opponentStatus = `${waitSeconds}s`;
  } else if (phase === 'playing' || phase === 'checking' || phase === 'submitted') {
    opponentMuted = false;
    opponentStatus = opponentDone ? 'Done' : 'Thinking…';
    opponentTone = opponentDone ? 'win' : 'turn';
  } else if (phase === 'intermission' && puzzleOutcome) {
    opponentMuted = false;
    const oppRes = puzzleOutcome.opponentResult;
    if (oppRes?.status === 'correct') {
      opponentStatus = `+${oppRes.points}`;
      opponentTone = 'win';
    } else if (oppRes?.status === 'timeout') {
      opponentStatus = 'Time up';
      opponentTone = 'loss';
    } else {
      opponentStatus = 'Missed';
      opponentTone = 'loss';
    }
  } else if (phase === 'ended' && roundResult) {
    opponentMuted = false;
    opponentStatus =
      roundResult.reason === 'opponent_disconnected'
        ? 'Left'
        : roundResult.result === 'loss'
          ? 'Winner'
          : roundResult.result === 'draw'
            ? 'Tie'
            : 'Defeated';
    opponentTone =
      roundResult.result === 'loss' ? 'win' : roundResult.result === 'draw' ? 'default' : 'loss';
  }

  let playerStatus = '';
  let playerTone = 'default';
  let playerScoreDisplay = inMatch ? myScore : null;

  if (reviewMatch) {
    playerScoreDisplay = reviewMatch.myScore;
    playerStatus =
      reviewMatch.result === 'win' ? 'Winner' : reviewMatch.result === 'draw' ? 'Tie' : 'Defeated';
    playerTone =
      reviewMatch.result === 'win' ? 'win' : reviewMatch.result === 'draw' ? 'default' : 'loss';
  } else if (phase === 'playing' || phase === 'checking') {
    playerStatus = `${remainingSeconds}s`;
    playerTone = isLastTenSeconds ? 'loss' : 'turn';
  } else if (phase === 'submitted') {
    if (moveAck?.outcome === 'correct') {
      playerStatus = `+${moveAck.points}`;
      playerTone = 'win';
    } else if (moveAck) {
      playerStatus = 'Missed';
      playerTone = 'loss';
    } else {
      playerStatus = 'Checking…';
    }
  } else if (phase === 'intermission' && puzzleOutcome) {
    const myRes = puzzleOutcome.myResult;
    if (myRes?.status === 'correct') {
      playerStatus = `+${myRes.points}`;
      playerTone = 'win';
    } else if (myRes?.status === 'timeout') {
      playerStatus = 'Time up';
      playerTone = 'loss';
    } else {
      playerStatus = 'Missed';
      playerTone = 'loss';
    }
  } else if (phase === 'ended' && roundResult) {
    playerStatus =
      roundResult.result === 'win'
        ? 'Winner'
        : roundResult.result === 'draw'
          ? 'Tie'
          : 'Defeated';
    playerTone =
      roundResult.result === 'win' ? 'win' : roundResult.result === 'draw' ? 'default' : 'loss';
  } else if (phase === 'queuing') {
    playerStatus = 'In queue';
  }

  const deltaText =
    activeSummary && typeof activeSummary.delta === 'number'
      ? activeSummary.delta >= 0
        ? `+${activeSummary.delta}`
        : `${activeSummary.delta}`
      : null;

  const promptText =
    movesLeft < mateIn
      ? hintRevealed
        ? movesLeft === 1
          ? 'Good! Finish the mate'
          : `Good! ${movesLeft} moves left`
        : 'Good! Keep going'
      : hintRevealed
        ? `${sideLabel} to move · Mate in ${mateIn}`
        : `${sideLabel} to move · Find checkmate`;

  const canOpenHistory =
    savedMatches.length > 0 && (phase === 'idle' || phase === 'ended');

  const handleOpenSavedMatch = (match) => {
    setReviewMatch(match);
    setReviewIndex(pickInitialReviewIndex(match.history));
    setShowHistoryDrawer(false);
  };

  const columnStyle = boardSize ? { maxWidth: `${boardSize}px` } : undefined;

  return (
    <main className="app-shell">
      <div className="game-column" style={columnStyle}>
        <header className="header">
          <div className="brand">
            <span className="brand-emblem" aria-hidden="true">♞</span>
            <span className="brand-title">
              Mate <span className="brand-duel">Duel!</span>
            </span>
            <span className="brand-tag">M1 to M3</span>
          </div>

          <div className="header-right">
            {canOpenHistory ? (
              <button
                type="button"
                className={`history-toggle${showHistoryDrawer ? ' active' : ''}`}
                onClick={() => setShowHistoryDrawer((v) => !v)}
              >
                History ({savedMatches.length})
              </button>
            ) : null}
            <button
              type="button"
              className="theme-toggle"
              onClick={toggleTheme}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              <ThemeIcon theme={theme} />
            </button>
          </div>
        </header>

        {inMatch ? (
          <div
            className="match-progress-bar"
            aria-label={`Puzzle ${Math.min(puzzleIndex + 1, totalPuzzles)} of ${totalPuzzles}`}
          >
            <div className="puzzle-pips">
              {Array.from({ length: totalPuzzles }).map((_, i) => {
                const rec = puzzleHistory[i];
                let cls = 'pip';
                if (rec) {
                  cls += rec.myStatus === 'correct' ? ' win' : ' loss';
                } else if (
                  i === puzzleIndex &&
                  (phase === 'playing' || phase === 'checking' || phase === 'submitted')
                ) {
                  cls += ' active';
                }
                return <span key={i} className={cls} />;
              })}
            </div>
            <span className="puzzle-counter tabular">
              Puzzle {Math.min(puzzleIndex + 1, totalPuzzles)} of {totalPuzzles}
            </span>
          </div>
        ) : null}

        <PlayerBar
          label={opponentLabel}
          muted={opponentMuted}
          rating={opponentRatingDisplay}
          country={opponentCountryDisplay}
          score={opponentScoreDisplay}
          statusText={opponentStatus}
          statusTone={opponentTone}
          isActive={!reviewMatch && (phase === 'playing' || phase === 'checking') && !opponentDone}
        />

        <div className={`timer-track${timerActive ? ' active' : ''}`}>
          <div className={`timer-fill ${timerTone}`} style={{ width: `${timerPct}%` }} />
        </div>

        <ChessBoardView
          phase={phase}
          initialFen={initialFen}
          fen={fen}
          puzzleIndex={puzzleIndex}
          lastReply={lastReply}
          submittedMove={submittedMove}
          moveAck={moveAck}
          puzzleOutcome={puzzleOutcome}
          reviewPuzzle={selectedReviewPuzzle}
          theme={theme}
          waitSeconds={waitSeconds}
          onSubmitMove={submitMove}
          onResizeBoard={handleResizeBoard}
        >
          {showHistoryDrawer ? (
            <div
              className="history-overlay"
              role="dialog"
              aria-label="Recent games"
              onClick={() => setShowHistoryDrawer(false)}
            >
              <div className="history-panel" onClick={(e) => e.stopPropagation()}>
                <div className="history-panel-head">
                  <span className="history-title">Recent Games</span>
                  <button
                    type="button"
                    className="history-close"
                    onClick={() => setShowHistoryDrawer(false)}
                    aria-label="Close history"
                  >
                    ×
                  </button>
                </div>
                <div className="history-list">
                  {savedMatches.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className="history-row"
                      onClick={() => handleOpenSavedMatch(m)}
                    >
                      <span className={`history-result ${m.result}`}>
                        {m.opponentCountry ? `${countryCodeToFlag(m.opponentCountry)} ` : ''}
                        {m.result === 'win' ? 'Win' : m.result === 'draw' ? 'Draw' : 'Loss'}
                      </span>
                      <span className="history-score tabular">
                        {m.myScore} - {m.opponentScore}
                      </span>
                      <span className="history-delta tabular">
                        {typeof m.delta === 'number'
                          ? m.delta >= 0
                            ? `+${m.delta}`
                            : `${m.delta}`
                          : ''}
                      </span>
                      <span className="history-time">{formatRelativeTime(m.playedAt)}</span>
                      <span className="history-review-cta">Review</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : null}
        </ChessBoardView>

        <PlayerBar
          label="You"
          rating={rating}
          country={country}
          score={playerScoreDisplay}
          sideColor={isViewingSummary || inMatch ? reviewSideToMove : null}
          statusText={playerStatus}
          statusTone={playerTone}
          isSelf
          isActive={!reviewMatch && phase === 'playing'}
        />

        <section className="action-panel">
          {!reviewMatch && phase === 'idle' ? (
            <button
              type="button"
              className="primary-btn"
              onClick={joinQueue}
              disabled={!connected}
            >
              Start Duel · 5 Puzzles
            </button>
          ) : null}

          {!reviewMatch && phase === 'queuing' ? (
            <button type="button" className="primary-btn secondary" onClick={leaveQueue}>
              Cancel
            </button>
          ) : null}

          {!reviewMatch && phase === 'playing' ? (
            <div className="prompt-strip">
              <span className="prompt-main">{promptText}</span>
              <span>Wrong move = 0 pts</span>
            </div>
          ) : null}

          {!reviewMatch && phase === 'checking' ? (
            <div className="prompt-strip">
              <span className="prompt-main">Checking move...</span>
              <span>{hintRevealed ? `Mate in ${mateIn}` : 'Find checkmate'}</span>
            </div>
          ) : null}

          {!reviewMatch && phase === 'submitted' ? (
            <div className="prompt-strip">
              <span className="prompt-main">
                {moveAck?.outcome === 'correct'
                  ? `Checkmate! +${moveAck.points} pts`
                  : moveAck
                    ? 'Wrong move · 0 pts'
                    : 'Move submitted…'}
              </span>
              <span>Waiting for opponent</span>
            </div>
          ) : null}

          {!reviewMatch && phase === 'intermission' && puzzleOutcome ? (
            <div className="prompt-strip solution-strip">
              <span className="prompt-main">
                <span className="result-solution">{puzzleOutcome.solution}</span>
              </span>
              <span className="strip-tail">
                {puzzleOutcome.isLastPuzzle ? 'Final results…' : 'Next…'}
              </span>
            </div>
          ) : null}

          {activeSummary ? (
            <>
              <div className={`result-card ${activeSummary.result}`}>
                <div className="result-top">
                  <div className="result-info">
                    <div className="result-title-row">
                      <span className="result-outcome">
                        {activeSummary.result === 'win'
                          ? 'Win'
                          : activeSummary.result === 'draw'
                            ? 'Draw'
                            : 'Loss'}
                      </span>
                      <span className="result-reason">
                        {formatMatchReason(activeSummary.result, activeSummary.reason)}
                        {reviewMatch ? ` · ${formatRelativeTime(reviewMatch.playedAt)}` : ''}
                      </span>
                    </div>
                    <div className="result-score tabular">
                      {activeSummary.myScore} - {activeSummary.opponentScore} pts
                    </div>
                  </div>

                  {deltaText !== null ? (
                    <div className="result-rating tabular">
                      <span className="rating-transition">
                        {activeSummary.previousRating} → {activeSummary.newRating}
                      </span>
                      <span
                        className={`rating-delta ${
                          activeSummary.delta > 0
                            ? 'positive'
                            : activeSummary.delta < 0
                              ? 'negative'
                              : 'neutral'
                        }`}
                      >
                        ({deltaText})
                      </span>
                    </div>
                  ) : null}
                </div>

                {activeSummary.history.length > 0 ? (
                  <>
                    <div className="summary-row" role="group" aria-label="Review puzzles">
                      {activeSummary.history.map((item, idx) => (
                        <button
                          key={item.puzzleIndex ?? idx}
                          type="button"
                          className={`summary-chip ${item.myStatus === 'correct' ? 'correct' : 'missed'}${reviewIndex === idx ? ' selected' : ''}`}
                          aria-pressed={reviewIndex === idx}
                          onClick={() => setReviewIndex(idx)}
                          title={`Review puzzle ${idx + 1} (M${item.mateIn || 1}): ${item.solution}`}
                        >
                          <span className="chip-pts tabular">
                            {item.myStatus === 'correct' ? `+${item.myPoints}` : '0'}
                          </span>
                          <span className="chip-san">M{item.mateIn || 1}</span>
                        </button>
                      ))}
                    </div>

                    {selectedReviewPuzzle ? (
                      <div className="review-detail">
                        <span className="review-tag">
                          #{reviewIndex + 1} M{selectedReviewPuzzle.mateIn || 1}
                        </span>
                        <span className="review-first">
                          First move:{' '}
                          <strong>{firstSanMove(selectedReviewPuzzle.solution)}</strong>
                        </span>
                        <span className="review-line">{selectedReviewPuzzle.solution}</span>
                      </div>
                    ) : null}
                  </>
                ) : null}
              </div>

              <button
                type="button"
                className="primary-btn"
                onClick={joinQueue}
                disabled={!connected}
              >
                {reviewMatch ? 'Start Duel · 5 Puzzles' : 'New Opponent'}
              </button>
            </>
          ) : null}

          {!connected ? (
            <div className="subtle-error">Connecting to game server…</div>
          ) : null}
        </section>
      </div>
    </main>
  );
}

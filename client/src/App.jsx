import { useEffect, useState } from 'react';
import { ChessBoardView } from './components/ChessBoardView.jsx';
import { PlayerBar } from './components/PlayerBar.jsx';
import { useGameSocket } from './hooks/useGameSocket.js';
import {
  BOARD_THEMES,
  loadStoredBoardTheme,
  saveStoredBoardTheme,
} from './utils/boardThemes.js';
import { countryCodeToFlag } from './utils/country.js';
// import { getCountryName } from './utils/country.js';
import { formatRelativeTime } from './utils/historyStorage.js';

const BOARD_SIZE_STORAGE_KEY = 'mate_duel_board_size_v2';
const MIN_BOARD_SIZE = 340;
const MAX_BOARD_SIZE = 920;

function computeMaxBoardSize() {
  if (typeof window === 'undefined') return 780;
  const isWide = window.innerWidth >= 1080;
  if (isWide) {
    // Tightly framed hero board with left (280px) + right (330px) rails + compact gaps.
    const horizontalBudget = window.innerWidth - 670;
    const verticalBudget = window.innerHeight - 36;
    return Math.max(380, Math.min(MAX_BOARD_SIZE, Math.floor(Math.min(horizontalBudget, verticalBudget))));
  }
  const horizontalBudget = window.innerWidth - 20;
  const verticalBudget = window.innerHeight - 300;
  return Math.max(300, Math.min(640, Math.floor(Math.min(horizontalBudget, verticalBudget))));
}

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

function computeStats(matches) {
  let wins = 0;
  let losses = 0;
  let draws = 0;
  let bestScore = 0;
  let streak = 0;
  let streakActive = true;

  for (const m of matches) {
    if (m.result === 'win') {
      wins += 1;
      if (streakActive) streak += 1;
    } else {
      streakActive = false;
      if (m.result === 'loss') losses += 1;
      else draws += 1;
    }
    if (typeof m.myScore === 'number' && m.myScore > bestScore) {
      bestScore = m.myScore;
    }
  }

  const total = wins + losses + draws;
  const winRate = total > 0 ? Math.round((wins / total) * 100) : 0;
  return { total, wins, losses, draws, winRate, bestScore, streak };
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

function BrandMark({ size = 28 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      className="brand-logo"
      aria-hidden="true"
    >
      <rect width="32" height="32" rx="8" fill="#10b981" />
      <path
        d="M9.5 23.5h13v-2h-13v2zm1.3-3.5h10.4l1.1-7.2-3.4 2.3L16 9.2l-2.9 5.9-3.4-2.3 1.1 7.2z"
        fill="#ffffff"
      />
    </svg>
  );
}

function ThemeIcon({ theme }) {
  if (theme === 'dark') {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
      </svg>
    );
  }
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  );
}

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
    // presence,
    waitSeconds,
    joinQueue,
    leaveQueue,
    submitMove,
  } = useGameSocket();

  const [reviewMatch, setReviewMatch] = useState(null);
  const [reviewIndex, setReviewIndex] = useState(null);
  const [showHistoryDrawer, setShowHistoryDrawer] = useState(false);
  const [theme, setTheme] = useState(loadInitialTheme);
  const [boardTheme, setBoardThemeState] = useState(loadStoredBoardTheme);
  const [boardSize, setBoardSize] = useState(loadSavedBoardSize);
  const [maxBoardSize, setMaxBoardSize] = useState(computeMaxBoardSize);

  const setBoardTheme = (id) => {
    setBoardThemeState(id);
    saveStoredBoardTheme(id);
  };

  useEffect(() => {
    const onResize = () => setMaxBoardSize(computeMaxBoardSize());
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const handleResizeBoard = (nextSize) => {
    const cap = computeMaxBoardSize();
    const clamped = Math.max(MIN_BOARD_SIZE, Math.min(cap, Math.round(nextSize)));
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

  useEffect(() => {
    if (phase === 'queuing' || phase === 'playing') {
      setShowHistoryDrawer(false);
      setReviewMatch(null);
      setReviewIndex(null);
    }
  }, [phase]);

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
    opponentLabel = 'Searching...';
    opponentStatus = `${waitSeconds}s`;
  } else if (phase === 'playing' || phase === 'checking' || phase === 'submitted') {
    opponentMuted = false;
    opponentStatus = opponentDone ? 'Done' : 'Thinking...';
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
      playerStatus = 'Checking...';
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

  const effectiveBoardSize = boardSize
    ? Math.min(boardSize, maxBoardSize)
    : maxBoardSize;
  const lastFiveMatches = savedMatches.slice(0, 5);
  const stats = computeStats(savedMatches);

  const progressBar = inMatch ? (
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
  ) : null;

  const opponentBarNode = (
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
  );

  const youBarNode = (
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
  );

  const timerNode = (
    <div className={`timer-track${timerActive ? ' active' : ''}`}>
      <div className={`timer-fill ${timerTone}`} style={{ width: `${timerPct}%` }} />
    </div>
  );

  const actionContent = (
    <section className="action-panel">
      {!reviewMatch && phase === 'idle' ? (
        <button
          type="button"
          className="primary-btn"
          onClick={joinQueue}
          disabled={!connected}
        >
          Start Duel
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
          <span className="strip-tail">Wrong = 0 pts</span>
        </div>
      ) : null}

      {!reviewMatch && phase === 'checking' ? (
        <div className="prompt-strip">
          <span className="prompt-main">Checking move...</span>
          <span className="strip-tail">{hintRevealed ? `Mate in ${mateIn}` : 'Find checkmate'}</span>
        </div>
      ) : null}

      {!reviewMatch && phase === 'submitted' ? (
        <div className="prompt-strip">
          <span className="prompt-main">
            {moveAck?.outcome === 'correct'
              ? `Checkmate! +${moveAck.points} pts`
              : moveAck
                ? 'Wrong move · 0 pts'
                : 'Move submitted...'}
          </span>
          <span className="strip-tail">Waiting</span>
        </div>
      ) : null}

      {!reviewMatch && phase === 'intermission' && puzzleOutcome ? (
        <div className="prompt-strip solution-strip">
          <span className="prompt-main">
            <span className="result-solution">{puzzleOutcome.solution}</span>
          </span>
          <span className="strip-tail">
            {puzzleOutcome.isLastPuzzle ? 'Final results...' : 'Next...'}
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
            {reviewMatch ? 'Start Duel' : 'New Opponent'}
          </button>
        </>
      ) : null}

      {!connected ? (
        <div className="subtle-error">Connecting to game server...</div>
      ) : null}
    </section>
  );

  /*
  const presenceCard =
    presence.online > 0 ? (
      <div className="presence-card" aria-label={`${presence.online} people online`}>
        <span className="presence-count tabular">
          <span className="presence-dot" aria-hidden="true" />
          People online: <strong>{presence.online}</strong>
        </span>
        {presence.topCountries.length > 0 ? (
          <div className="presence-flags" aria-label="Top countries online">
            {presence.topCountries.map((entry) => {
              const flag = countryCodeToFlag(entry.code);
              if (!flag) return null;
              const name = getCountryName(entry.code);
              return (
                <span
                  key={entry.code}
                  className="presence-flag-item tabular"
                  title={`${name}: ${entry.count}`}
                  aria-label={`${name}: ${entry.count}`}
                >
                  <span>{flag}</span>
                  <span className="presence-flag-num">{entry.count}</span>
                </span>
              );
            })}
          </div>
        ) : null}
      </div>
    ) : null;
  */

  const lastFiveCard = (
    <div className="rail-card last-five-card">
      <div className="rail-head-row">
        <h2 className="rail-heading">Last 5 Games</h2>
        {lastFiveMatches.length > 0 ? (
          <span className="rail-sub tabular">{lastFiveMatches.length}/5</span>
        ) : null}
      </div>

      {lastFiveMatches.length === 0 ? (
        <p className="rail-empty">Finish a duel to track your puzzle streaks and opponents.</p>
      ) : (
        <div className="recent-list">
          {lastFiveMatches.map((m) => {
            const bits = Array.from({ length: 5 }).map((_, i) =>
              m.history?.[i]?.myStatus === 'correct' ? 1 : 0,
            );
            const flag = countryCodeToFlag(m.opponentCountry);
            const isActiveReview = reviewMatch?.id === m.id;
            return (
              <button
                key={m.id}
                type="button"
                className={`recent-card${isActiveReview ? ' active' : ''}`}
                onClick={() => handleOpenSavedMatch(m)}
                title="Click to review puzzles"
              >
                <div className="recent-top">
                  <span className="recent-opp">
                    <span className="recent-flag" aria-hidden="true">{flag || '♟'}</span>
                    <span className={`recent-outcome ${m.result}`}>
                      {m.result === 'win' ? 'Win' : m.result === 'draw' ? 'Draw' : 'Loss'}
                    </span>
                  </span>
                  <span className="recent-score tabular">
                    {m.myScore} - {m.opponentScore}
                  </span>
                </div>
                <div className="recent-bottom">
                  <div className="binary-row" aria-label={`Puzzle results: ${bits.join(' ')}`}>
                    {bits.map((b, idx) => (
                      <span key={idx} className={`bit ${b === 1 ? 'hit' : 'miss'} tabular`}>
                        {b}
                      </span>
                    ))}
                  </div>
                  <span
                    className={`recent-delta tabular ${
                      m.delta > 0 ? 'positive' : m.delta < 0 ? 'negative' : 'neutral'
                    }`}
                  >
                    {typeof m.delta === 'number'
                      ? m.delta >= 0
                        ? `+${m.delta}`
                        : `${m.delta}`
                      : ''}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );

  const boardThemeSwatches = (
    <div className="swatch-row" role="group" aria-label="Board theme">
      {BOARD_THEMES.map((bt) => (
        <button
          key={bt.id}
          type="button"
          className={`board-swatch${boardTheme === bt.id ? ' active' : ''}`}
          onClick={() => setBoardTheme(bt.id)}
          title={bt.name}
          aria-label={`${bt.name} board theme`}
          aria-pressed={boardTheme === bt.id}
        >
          <span className="swatch-half" style={{ background: bt.light }} />
          <span className="swatch-half" style={{ background: bt.dark }} />
        </button>
      ))}
    </div>
  );

  return (
    <main className="app-shell">
      <div className="desktop-layout">
        {/* Left rail (desktop only): Brand + Overview + Board Theme + Rules */}
        <aside className="side-rail left-rail" aria-label="Brand, stats, themes, and rules">
          <div className="rail-brand-row">
            <div className="brand">
              <BrandMark size={34} />
              <span className="brand-title">
                Mate <span className="brand-duel">Duel</span>
              </span>
            </div>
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

          <div className="rail-card">
            <h2 className="rail-heading">Overview</h2>
            <div className="stat-grid">
              <div className="stat-item">
                <span className="stat-value tabular">{rating}</span>
                <span className="stat-label">Rating</span>
              </div>
              <div className="stat-item">
                <span className="stat-value tabular">{stats.bestScore}</span>
                <span className="stat-label">Best / 100</span>
              </div>
              <div className="stat-item">
                <span className="stat-value tabular">{stats.total > 0 ? `${stats.winRate}%` : '-'}</span>
                <span className="stat-label">Win rate</span>
              </div>
              <div className="stat-item">
                <span className="stat-value tabular">{stats.streak}</span>
                <span className="stat-label">Streak</span>
              </div>
            </div>
            {stats.total > 0 ? (
              <div className="record-line tabular">
                {stats.wins}W · {stats.losses}L{stats.draws > 0 ? ` · ${stats.draws}D` : ''}
              </div>
            ) : null}
          </div>

          <div className="rail-card">
            <h2 className="rail-heading">Board Theme</h2>
            {boardThemeSwatches}
          </div>

          <div className="rail-card">
            <h2 className="rail-heading">How to Play</h2>
            <ul className="rules-list">
              <li>5 checkmate puzzles per duel</li>
              <li>10 to 20 pts based on speed</li>
              <li>Wrong move or timeout scores 0</li>
              <li>Depth hint unlocks after 10s</li>
              <li>Timer turns red under 10s</li>
            </ul>
          </div>

          <div className="rail-spacer" />

          {canOpenHistory ? (
            <button
              type="button"
              className={`history-rail-btn${showHistoryDrawer ? ' active' : ''}`}
              onClick={() => setShowHistoryDrawer((v) => !v)}
            >
              All Recent Games ({savedMatches.length})
            </button>
          ) : null}
        </aside>

        {/* Center column: Hero Chessboard (mobile also shows compact stacked chrome) */}
        <div className="center-stage">
          <div className="mobile-only mobile-header">
            <header className="header">
              <div className="brand">
                <BrandMark size={26} />
                <span className="brand-title">
                  Mate <span className="brand-duel">Duel</span>
                </span>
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
            {progressBar}
            {opponentBarNode}
          </div>

          <div
            className="hero-board-wrap"
            style={{ width: `${effectiveBoardSize}px`, maxWidth: '100%' }}
          >
            <div className="desktop-only desktop-timer-top">{timerNode}</div>
            <div className="mobile-only">{timerNode}</div>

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
              boardTheme={boardTheme}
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
          </div>

          <div className="mobile-only mobile-footer">
            {youBarNode}
            {actionContent}
            {phase === 'idle' ? (
              <div className="mobile-swatches">{boardThemeSwatches}</div>
            ) : null}
          </div>
        </div>

        {/* Right rail (desktop only): Opponent top, Action + Last 5 middle, You bottom */}
        <aside className="side-rail right-rail" aria-label="Match panel and last 5 games">
          <div className="right-top-group">
            {opponentBarNode}
            {progressBar}
          </div>

          {actionContent}

          <div className="rail-spacer" />

          {/* {presenceCard} */}

          {lastFiveCard}

          <div className="right-bottom-group">{youBarNode}</div>
        </aside>
      </div>
    </main>
  );
}

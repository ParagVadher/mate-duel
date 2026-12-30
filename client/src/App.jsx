import { useEffect, useState } from 'react';
import { ChessBoardView } from './components/ChessBoardView.jsx';
import { LiveChessView } from './components/LiveChessView.jsx';
import { PlayerBar } from './components/PlayerBar.jsx';
import { ReviewView } from './components/ReviewView.jsx';
import { SettingsMenu } from './components/SettingsMenu.jsx';
import { useGameReview } from './hooks/useGameReview.js';
import { useGameSocket } from './hooks/useGameSocket.js';
import { useLiveChess } from './hooks/useLiveChess.js';
import { useSoloMode } from './hooks/useSoloMode.js';
import { loadStoredBoardTheme, saveStoredBoardTheme } from './utils/boardThemes.js';
import { countryCodeToFlag } from './utils/country.js';
import { formatRelativeTime } from './utils/historyStorage.js';
import { unlockAudio } from './utils/sounds.js';

const BOARD_SIZE_STORAGE_KEY = 'mate_duel_board_size_v2';
const MIN_BOARD_SIZE = 340;
const MAX_BOARD_SIZE = 920;

function computeMaxBoardSize() {
  if (typeof window === 'undefined') return 780;
  const isWide = window.innerWidth >= 1080;
  if (isWide) {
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

function BrandMark({ size = 38 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      className="brand-logo"
      aria-hidden="true"
    >
      <rect className="brand-logo-bg" width="32" height="32" />
      <path
        className="brand-logo-fg"
        d="M9.5 23.5h13v-2h-13v2zm1.3-3.5h10.4l1.1-7.2-3.4 2.3L16 9.2l-2.9 5.9-3.4-2.3 1.1 7.2z"
      />
    </svg>
  );
}

function formatMatchReason(reason) {
  switch (reason) {
    case 'opponent_disconnected':
      return 'Opponent left';
    case 'disconnect':
      return 'Forfeit';
    default:
      return '';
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

function LiveChessContainer(props) {
  const live = useLiveChess(props.soundEnabled);
  return <LiveChessView live={live} {...props} />;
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
    soundEnabled,
    toggleSound,
    waitSeconds,
    joinQueue,
    leaveQueue,
    submitMove,
  } = useGameSocket();

  const solo = useSoloMode(soundEnabled);
  const review = useGameReview();

  const [mode, setMode] = useState('duel'); // 'duel' | 'solo' | 'review' | 'live'
  const [reviewMatch, setReviewMatch] = useState(null);
  const [reviewIndex, setReviewIndex] = useState(null);
  const [showHistoryDrawer, setShowHistoryDrawer] = useState(false);
  const [theme, setTheme] = useState(loadInitialTheme);
  const [boardTheme, setBoardThemeState] = useState(loadStoredBoardTheme);
  const [boardSize, setBoardSize] = useState(loadSavedBoardSize);
  const [maxBoardSize, setMaxBoardSize] = useState(computeMaxBoardSize);

  const isSolo = mode === 'solo';
  const isReviewMode = mode === 'review';
  const isLiveMode = mode === 'live';

  const switchMode = (nextMode) => {
    if (nextMode === mode) return;
    unlockAudio();
    setShowHistoryDrawer(false);
    setReviewMatch(null);
    setReviewIndex(null);
    if (nextMode === 'solo') {
      if (phase === 'queuing') leaveQueue();
      review.cancelAnalysis();
      setMode('solo');
      if (solo.phase === 'idle') {
        solo.nextPuzzle();
      }
    } else if (nextMode === 'review') {
      if (phase === 'queuing') leaveQueue();
      solo.resetView();
      setMode('review');
    } else if (nextMode === 'live') {
      if (phase === 'queuing') leaveQueue();
      review.cancelAnalysis();
      solo.resetView();
      setMode('live');
    } else {
      review.cancelAnalysis();
      solo.resetView();
      setMode('duel');
    }
  };

  const handleOpenPgnInReview = (pgn) => {
    unlockAudio();
    setMode('review');
    review.setInput(pgn);
    review.startReview(pgn, review.depth);
  };

  // Allow Enter / Space to jump to next puzzle in Solo once finished.
  useEffect(() => {
    if (!isSolo || solo.phase !== 'done') return undefined;
    const onKey = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        if (e.target.tagName === 'BUTTON' || e.target.tagName === 'INPUT') return;
        e.preventDefault();
        solo.nextPuzzle();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isSolo, solo]);

  const handleStartQueue = () => {
    unlockAudio();
    joinQueue();
  };

  const handleMoveSubmit = (movePayload) => {
    unlockAudio();
    submitMove(movePayload);
  };

  const handleSoloMoveSubmit = (movePayload) => {
    unlockAudio();
    solo.submitMove(movePayload);
  };

  const handleSoloNext = () => {
    unlockAudio();
    solo.nextPuzzle();
  };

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

  const activeSummary =
    !isSolo && reviewMatch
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
      : !isSolo && phase === 'ended' && roundResult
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

  const inDuelMatch =
    !isSolo &&
    !reviewMatch &&
    (phase === 'playing' ||
      phase === 'checking' ||
      phase === 'submitted' ||
      phase === 'intermission' ||
      phase === 'ended');

  // --- Shared board / timer state depending on active mode ---
  const soloDurationMs = solo.puzzle?.durationMs || 15000;
  const soloMateIn = solo.puzzle?.mateIn || 1;
  const soloFirstMove = solo.puzzle?.moves?.[0] || null;
  const soloPseudoOutcome =
    solo.phase === 'done' && solo.puzzle && solo.result
      ? {
          solution: solo.puzzle.solution,
          firstMoveUci: soloFirstMove,
          mateIn: soloMateIn,
          myResult: solo.result,
        }
      : null;

  const activePhase = isSolo
    ? solo.phase === 'done'
      ? 'intermission'
      : solo.phase
    : phase;
  const activeInitialFen = isSolo ? solo.puzzle?.fen || null : initialFen;
  const activeFen = isSolo ? solo.fen : fen;
  const activeMateIn = isSolo ? soloMateIn : mateIn;
  const activeMovesLeft = isSolo ? solo.movesLeft : movesLeft;
  const activeDurationMs = isSolo ? soloDurationMs : durationMs;
  const activeRemainingMs = isSolo ? solo.remainingMs : remainingMs;
  const activeLastReply = isSolo ? solo.lastReply : lastReply;
  const activeSubmittedMove = isSolo ? solo.submittedMove : submittedMove;
  const activeMoveAck = isSolo
    ? solo.result
      ? {
          outcome: solo.result.status,
          points: solo.result.points,
          solution: solo.puzzle?.solution,
          firstMoveUci: soloFirstMove,
        }
      : null
    : moveAck;
  const activePuzzleOutcome = isSolo ? soloPseudoOutcome : puzzleOutcome;
  const activePuzzleIndex = isSolo ? solo.puzzleNum : puzzleIndex;

  const sideToMove = activeInitialFen
    ? activeInitialFen.split(' ')[1] === 'b'
      ? 'black'
      : 'white'
    : null;
  const sideLabel = sideToMove === 'black' ? 'Black' : 'White';
  const reviewSideToMove = selectedReviewPuzzle?.fen
    ? selectedReviewPuzzle.fen.split(' ')[1] === 'b'
      ? 'black'
      : 'white'
    : sideToMove;

  // Timer visibly freezes in both Duel ('submitted') and Solo ('done') once player finishes!
  const timerRunning =
    !reviewMatch &&
    (isSolo
      ? solo.phase === 'playing' || solo.phase === 'checking'
      : phase === 'playing' || phase === 'checking');
  const timerVisible =
    !reviewMatch &&
    (isSolo
      ? solo.phase === 'playing' || solo.phase === 'checking' || solo.phase === 'done'
      : phase === 'playing' || phase === 'checking' || phase === 'submitted');
  const timerPct = timerVisible
    ? Math.max(0, Math.min(100, (activeRemainingMs / activeDurationMs) * 100))
    : 0;
  const elapsedMs = Math.max(0, activeDurationMs - activeRemainingMs);
  const hintRevealed = elapsedMs >= 10000;
  const isLastTenSeconds = timerVisible && activeRemainingMs <= 10000;
  const timerTone = isLastTenSeconds ? 'urgent' : 'ok';
  const remainingSeconds = Math.ceil(Math.max(0, activeRemainingMs) / 1000);

  let opponentLabel = 'Opponent';
  let opponentMuted = true;
  let opponentRatingDisplay = opponentRating;
  let opponentCountryDisplay = inDuelMatch ? opponentCountry : null;
  let opponentScoreDisplay = inDuelMatch ? opponentScore : null;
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
  let playerScoreDisplay = inDuelMatch ? myScore : null;

  if (isSolo) {
    playerScoreDisplay = solo.stats.points;
    if (solo.phase === 'playing' || solo.phase === 'checking') {
      playerStatus = `${remainingSeconds}s`;
      playerTone = isLastTenSeconds ? 'loss' : 'turn';
    } else if (solo.phase === 'done' && solo.result) {
      playerStatus =
        solo.result.status === 'correct'
          ? `+${solo.result.points}`
          : solo.result.status === 'timeout'
            ? 'Time up'
            : 'Missed';
      playerTone = solo.result.status === 'correct' ? 'win' : 'loss';
    }
  } else if (reviewMatch) {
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
    activeMovesLeft < activeMateIn
      ? hintRevealed
        ? activeMovesLeft === 1
          ? 'Good! Finish the mate'
          : `Good! ${activeMovesLeft} moves left`
        : 'Good! Keep going'
      : hintRevealed
        ? `${sideLabel} to move · Mate in ${activeMateIn}`
        : `${sideLabel} to move · Find checkmate`;

  const canOpenHistory =
    !isSolo && savedMatches.length > 0 && (phase === 'idle' || phase === 'ended');

  const handleOpenSavedMatch = (match) => {
    setMode('duel');
    setReviewMatch(match);
    setReviewIndex(pickInitialReviewIndex(match.history));
    setShowHistoryDrawer(false);
  };

  const effectiveBoardSize = boardSize
    ? Math.min(boardSize, maxBoardSize)
    : maxBoardSize;
  const stats = computeStats(savedMatches);
  const soloAccuracy =
    solo.stats.attempted > 0
      ? `${Math.round((solo.stats.solved / solo.stats.attempted) * 100)}%`
      : '-';

  const summaryReasonParts = activeSummary
    ? [
        formatMatchReason(activeSummary.reason),
        reviewMatch ? formatRelativeTime(reviewMatch.playedAt) : '',
      ].filter(Boolean)
    : [];

  const progressBar = inDuelMatch ? (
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

  const opponentBarNode = isSolo ? (
    <div className="solo-banner-card">
      <div>
        <div className="solo-title">Solo Practice</div>
        <div className="solo-sub tabular">
          {solo.puzzle ? `Puzzle #${solo.puzzleNum}` : 'Timed checkmates'}
        </div>
      </div>
      <div className={`player-status tabular${timerRunning ? (isLastTenSeconds ? ' loss' : ' turn') : ''}`}>
        {solo.phase === 'playing' || solo.phase === 'checking' || solo.phase === 'done'
          ? `${remainingSeconds}s`
          : ''}
      </div>
    </div>
  ) : (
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
      rating={isSolo ? null : rating}
      country={country}
      score={playerScoreDisplay}
      sideColor={isSolo || isViewingSummary || inDuelMatch ? reviewSideToMove : null}
      statusText={playerStatus}
      statusTone={playerTone}
      isSelf
      isActive={isSolo ? solo.phase === 'playing' : !reviewMatch && phase === 'playing'}
    />
  );

  const timerNode = (
    <div className={`timer-track${timerVisible ? ' active' : ''}${timerRunning ? '' : ' frozen'}`}>
      <div className={`timer-fill ${timerTone}`} style={{ width: `${timerPct}%` }} />
    </div>
  );

  const actionContent = isSolo ? (
    <section className="action-panel">
      {solo.phase === 'idle' ? (
        <>
          <button
            type="button"
            className="primary-btn"
            onClick={handleSoloNext}
            disabled={solo.loading}
          >
            {solo.loading ? 'Loading...' : 'Start Solo'}
          </button>
          <button
            type="button"
            className="primary-btn secondary"
            onClick={() => switchMode('duel')}
          >
            Play Duel
          </button>
          <button
            type="button"
            className="primary-btn secondary"
            onClick={() => switchMode('review')}
          >
            Review Game
          </button>
        </>
      ) : null}

      {solo.phase === 'playing' ? (
        <>
          <div className="prompt-strip">
            <span className="prompt-main">{promptText}</span>
            <span className="strip-tail">Wrong = 0 pts</span>
          </div>
          <button
            type="button"
            className="primary-btn secondary"
            onClick={() => switchMode('duel')}
          >
            Back to Duel
          </button>
        </>
      ) : null}

      {solo.phase === 'checking' ? (
        <div className="prompt-strip">
          <span className="prompt-main">Checking move...</span>
          <span className="strip-tail">{hintRevealed ? `Mate in ${soloMateIn}` : 'Find checkmate'}</span>
        </div>
      ) : null}

      {solo.phase === 'done' && solo.result && solo.puzzle ? (
        <>
          <div className={`result-card ${solo.result.status === 'correct' ? 'win' : 'loss'}`}>
            <div className="result-top">
              <div className="result-info">
                <div className="result-title-row">
                  <span className="result-outcome">
                    {solo.result.status === 'correct'
                      ? 'Solved'
                      : solo.result.status === 'timeout'
                        ? 'Time up'
                        : 'Wrong move'}
                  </span>
                  <span className="result-reason">Mate in {soloMateIn}</span>
                </div>
                <div className="result-line-text">{solo.puzzle.solution}</div>
              </div>
              <div className="result-rating tabular">
                <span className={`rating-delta ${solo.result.status === 'correct' ? 'positive' : 'negative'}`}>
                  {solo.result.status === 'correct' ? `+${solo.result.points} pts` : '0 pts'}
                </span>
                <span className="rating-sub">
                  {(solo.result.elapsedMs / 1000).toFixed(1)}s
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            className="primary-btn"
            onClick={handleSoloNext}
            disabled={solo.loading}
          >
            {solo.loading ? 'Loading...' : 'Next Puzzle'}
          </button>
          <button
            type="button"
            className="primary-btn secondary"
            onClick={() => switchMode('duel')}
          >
            Play Duel
          </button>
        </>
      ) : null}
    </section>
  ) : (
    <section className="action-panel">
      {!reviewMatch && phase === 'idle' ? (
        <>
          <button
            type="button"
            className="primary-btn"
            onClick={handleStartQueue}
            disabled={!connected}
          >
            Start Duel
          </button>
          <button
            type="button"
            className="primary-btn secondary"
            onClick={() => switchMode('solo')}
          >
            Play Solo
          </button>
          <button
            type="button"
            className="primary-btn secondary"
            onClick={() => switchMode('live')}
          >
            Play Chess
          </button>
          <button
            type="button"
            className="primary-btn secondary"
            onClick={() => switchMode('review')}
          >
            Review Game
          </button>
        </>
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
        <div className="prompt-strip solution-strip">
          <span className="prompt-main">
            {moveAck?.outcome === 'correct'
              ? `Checkmate! +${moveAck.points} pts`
              : moveAck?.solution
                ? moveAck.solution
                : 'Wrong move · 0 pts'}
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
                  {summaryReasonParts.length > 0 ? (
                    <span className="result-reason">{summaryReasonParts.join(' · ')}</span>
                  ) : null}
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
                      title={`Review puzzle ${idx + 1}: ${item.solution}`}
                    >
                      <span className="chip-pts tabular">
                        {item.myStatus === 'correct' ? `+${item.myPoints}` : '0'}
                      </span>
                    </button>
                  ))}
                </div>

                {selectedReviewPuzzle ? (
                  <div className="review-detail">
                    <span className="review-tag">#{reviewIndex + 1}</span>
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
            onClick={handleStartQueue}
            disabled={!connected}
          >
            {reviewMatch ? 'Start Duel' : 'New Opponent'}
          </button>
          <button
            type="button"
            className="primary-btn secondary"
            onClick={() => switchMode('solo')}
          >
            Play Solo
          </button>
          <button
            type="button"
            className="primary-btn secondary"
            onClick={() => switchMode('live')}
          >
            Play Chess
          </button>
          <button
            type="button"
            className="primary-btn secondary"
            onClick={() => switchMode('review')}
          >
            Review Game
          </button>
        </>
      ) : null}

      {!connected ? (
        <div className="subtle-error">Connecting to game server...</div>
      ) : null}
    </section>
  );

  if (isLiveMode) {
    return (
      <LiveChessContainer
        brandNode={
          <div className="brand">
            <BrandMark size={40} />
            <span className="brand-title">
              Mate <span className="brand-duel">Duel</span>
            </span>
          </div>
        }
        theme={theme}
        onToggleTheme={toggleTheme}
        boardTheme={boardTheme}
        onSelectBoardTheme={setBoardTheme}
        soundEnabled={soundEnabled}
        onToggleSound={toggleSound}
        onBackToDuel={() => switchMode('duel')}
        onReviewPgn={handleOpenPgnInReview}
        effectiveBoardSize={effectiveBoardSize}
      />
    );
  }

  if (isReviewMode) {
    return (
      <ReviewView
        review={review}
        brandNode={
          <div className="brand">
            <BrandMark size={40} />
            <span className="brand-title">
              Mate <span className="brand-duel">Duel</span>
            </span>
          </div>
        }
        theme={theme}
        onToggleTheme={toggleTheme}
        boardTheme={boardTheme}
        onSelectBoardTheme={setBoardTheme}
        soundEnabled={soundEnabled}
        onToggleSound={toggleSound}
        onBackToDuel={() => switchMode('duel')}
        effectiveBoardSize={effectiveBoardSize}
      />
    );
  }

  return (
    <main className="app-shell">
      <div className="desktop-layout">
        {/* Left rail (desktop only) */}
        <aside className="side-rail left-rail" aria-label="Brand, stats, and rules">
          <div className="rail-brand-row">
            <div className="brand">
              <BrandMark size={40} />
              <span className="brand-title">
                Mate <span className="brand-duel">Duel</span>
              </span>
            </div>
            <SettingsMenu
              theme={theme}
              onToggleTheme={toggleTheme}
              boardTheme={boardTheme}
              onSelectBoardTheme={setBoardTheme}
              soundEnabled={soundEnabled}
              onToggleSound={toggleSound}
              align="left"
            />
          </div>

          <div className="rail-card">
            <h2 className="rail-heading">{isSolo ? 'Solo Stats' : 'Overview'}</h2>
            {isSolo ? (
              <div className="stat-grid">
                <div className="stat-item">
                  <span className="stat-value tabular">{solo.stats.points}</span>
                  <span className="stat-label">Points</span>
                </div>
                <div className="stat-item">
                  <span className="stat-value tabular">{solo.stats.solved}</span>
                  <span className="stat-label">Solved</span>
                </div>
                <div className="stat-item">
                  <span className="stat-value tabular">{soloAccuracy}</span>
                  <span className="stat-label">Accuracy</span>
                </div>
                <div className="stat-item">
                  <span className="stat-value tabular">{solo.stats.streak}</span>
                  <span className="stat-label">Streak</span>
                </div>
              </div>
            ) : (
              <>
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
              </>
            )}
          </div>

          <div className="rail-card">
            <h2 className="rail-heading">How to Play</h2>
            <ul className="rules-list">
              {isSolo ? (
                <>
                  <li>Practice checkmates at your pace</li>
                  <li>10 to 20 pts based on speed</li>
                  <li>Wrong move or timeout scores 0</li>
                  <li>Depth hint unlocks after 10s</li>
                  <li>Press Enter for the next puzzle</li>
                </>
              ) : (
                <>
                  <li>5 checkmate puzzles per duel</li>
                  <li>10 to 20 pts based on speed</li>
                  <li>Wrong move or timeout scores 0</li>
                  <li>Depth hint unlocks after 10s</li>
                  <li>Timer turns red under 10s</li>
                </>
              )}
            </ul>
          </div>

          <div className="rail-spacer" />

          {canOpenHistory ? (
            <button
              type="button"
              className={`history-rail-btn${showHistoryDrawer ? ' active' : ''}`}
              onClick={() => setShowHistoryDrawer((v) => !v)}
            >
              Recent Games ({savedMatches.length})
            </button>
          ) : null}
        </aside>

        {/* Center column: Hero Chessboard */}
        <div className="center-stage">
          <div className="mobile-only mobile-header">
            <header className="header">
              <div className="brand">
                <BrandMark size={32} />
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
                <SettingsMenu
                  theme={theme}
                  onToggleTheme={toggleTheme}
                  boardTheme={boardTheme}
                  onSelectBoardTheme={setBoardTheme}
                  soundEnabled={soundEnabled}
                  onToggleSound={toggleSound}
                  align="right"
                />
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
              phase={activePhase}
              initialFen={activeInitialFen}
              fen={activeFen}
              puzzleIndex={activePuzzleIndex}
              lastReply={activeLastReply}
              submittedMove={activeSubmittedMove}
              moveAck={activeMoveAck}
              puzzleOutcome={activePuzzleOutcome}
              reviewPuzzle={selectedReviewPuzzle}
              boardTheme={boardTheme}
              waitSeconds={waitSeconds}
              onSubmitMove={isSolo ? handleSoloMoveSubmit : handleMoveSubmit}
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
          </div>
        </div>

        {/* Right rail (desktop only) */}
        <aside className="side-rail right-rail" aria-label="Match panel">
          <div className="right-top-group">
            {opponentBarNode}
            {progressBar}
          </div>

          {actionContent}

          <div className="rail-spacer" />

          <div className="right-bottom-group">{youBarNode}</div>
        </aside>
      </div>
    </main>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  playCorrectSound,
  playStepSound,
  playWrongSound,
} from '../utils/sounds.js';

const SOLO_STATS_KEY = 'mate_duel_solo_stats';

function loadSoloStats() {
  try {
    const raw = window.localStorage.getItem(SOLO_STATS_KEY);
    if (!raw) return { points: 0, solved: 0, attempted: 0, streak: 0, bestStreak: 0 };
    const parsed = JSON.parse(raw);
    return {
      points: Number(parsed.points) || 0,
      solved: Number(parsed.solved) || 0,
      attempted: Number(parsed.attempted) || 0,
      streak: Number(parsed.streak) || 0,
      bestStreak: Number(parsed.bestStreak) || 0,
    };
  } catch {
    return { points: 0, solved: 0, attempted: 0, streak: 0, bestStreak: 0 };
  }
}

function saveSoloStats(stats) {
  try {
    window.localStorage.setItem(SOLO_STATS_KEY, JSON.stringify(stats));
  } catch {
    // Ignore storage errors.
  }
}

function parseUci(uci) {
  if (typeof uci !== 'string' || uci.length < 4) return null;
  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  const promotion = uci.length >= 5 ? uci[4] : undefined;
  return promotion ? { from, to, promotion } : { from, to };
}

function scoreSolo(elapsedMs, durationMs) {
  const clamped = Math.max(0, Math.min(durationMs, elapsedMs));
  const ratio = (durationMs - clamped) / durationMs;
  return 10 + Math.round(10 * ratio);
}

export function useSoloMode(soundEnabled) {
  const soundRef = useRef(soundEnabled);
  const startedAtRef = useRef(0);
  const deadlineRef = useRef(0);
  const replyTimerRef = useRef(null);
  const lastIdRef = useRef(null);

  const [loading, setLoading] = useState(false);
  const [puzzle, setPuzzle] = useState(null);
  const [puzzleNum, setPuzzleNum] = useState(0);
  const [phase, setPhase] = useState('idle'); // 'idle' | 'playing' | 'checking' | 'done'
  const [fen, setFen] = useState(null);
  const [step, setStep] = useState(0);
  const [movesLeft, setMovesLeft] = useState(1);
  const [lastReply, setLastReply] = useState(null);
  const [submittedMove, setSubmittedMove] = useState(null);
  const [result, setResult] = useState(null); // { status: 'correct'|'wrong'|'timeout', points, elapsedMs }
  const [remainingMs, setRemainingMs] = useState(15000);
  const [stats, setStats] = useState(loadSoloStats);

  useEffect(() => {
    soundRef.current = soundEnabled;
  }, [soundEnabled]);

  const clearReplyTimer = useCallback(() => {
    if (replyTimerRef.current) {
      window.clearTimeout(replyTimerRef.current);
      replyTimerRef.current = null;
    }
  }, []);

  const recordOutcome = useCallback((isCorrect, points) => {
    setStats((prev) => {
      const nextStreak = isCorrect ? prev.streak + 1 : 0;
      const next = {
        points: prev.points + points,
        solved: prev.solved + (isCorrect ? 1 : 0),
        attempted: prev.attempted + 1,
        streak: nextStreak,
        bestStreak: Math.max(prev.bestStreak, nextStreak),
      };
      saveSoloStats(next);
      return next;
    });
  }, []);

  const fetchNextPuzzle = useCallback(async () => {
    clearReplyTimer();
    setLoading(true);
    try {
      const query = lastIdRef.current ? `?exclude=${encodeURIComponent(lastIdRef.current)}` : '';
      const res = await fetch(`/api/puzzle${query}`);
      if (!res.ok) throw new Error('Failed to load puzzle');
      const data = await res.json();
      lastIdRef.current = data.id;
      const dur = data.durationMs || 15000;
      startedAtRef.current = Date.now();
      deadlineRef.current = startedAtRef.current + dur;

      setPuzzle(data);
      setPuzzleNum((n) => n + 1);
      setFen(data.fen);
      setStep(0);
      setMovesLeft(data.mateIn || 1);
      setLastReply(null);
      setSubmittedMove(null);
      setResult(null);
      setRemainingMs(dur);
      setPhase('playing');
    } catch {
      setPhase('idle');
    } finally {
      setLoading(false);
    }
  }, [clearReplyTimer]);

  useEffect(() => {
    if (phase !== 'playing') return undefined;
    const timer = window.setInterval(() => {
      const left = Math.max(0, deadlineRef.current - Date.now());
      setRemainingMs(left);
      if (left <= 0) {
        window.clearInterval(timer);
        setPhase('done');
        setResult({
          status: 'timeout',
          points: 0,
          elapsedMs: puzzle?.durationMs || 15000,
        });
        recordOutcome(false, 0);
        if (soundRef.current) playWrongSound();
      }
    }, 80);
    return () => window.clearInterval(timer);
  }, [phase, puzzle, recordOutcome]);

  useEffect(() => () => clearReplyTimer(), [clearReplyTimer]);

  const submitSoloMove = useCallback(
    ({ from, to, promotion, resultFen }) => {
      if (phase !== 'playing' || !puzzle) return;
      const submittedUci = `${from}${to}${promotion || ''}`;
      const expectedMoves = puzzle.moves || [];
      const expectedUci = expectedMoves[step];
      const elapsedMs = Math.max(0, Math.min(puzzle.durationMs, Date.now() - startedAtRef.current));
      const frozenLeft = Math.max(0, deadlineRef.current - Date.now());

      setSubmittedMove({ from, to, promotion, resultFen });
      setLastReply(null);

      // Exact match against pre-verified winning line
      if (expectedUci && submittedUci === expectedUci) {
        const isFinal = step >= expectedMoves.length - 1;
        if (isFinal) {
          const pts = scoreSolo(elapsedMs, puzzle.durationMs);
          setRemainingMs(frozenLeft);
          setResult({ status: 'correct', points: pts, elapsedMs });
          setPhase('done');
          recordOutcome(true, pts);
          if (soundRef.current) playCorrectSound();
          return;
        }

        // Intermediate move: animate player's move then forced reply
        if (soundRef.current) playStepSound();
        setPhase('checking');
        const chess = new Chess(fen);
        chess.move(parseUci(expectedUci));
        const afterPlayerFen = chess.fen();
        setFen(afterPlayerFen);

        const replyMove = parseUci(expectedMoves[step + 1]);
        const replyApplied = replyMove ? chess.move(replyMove) : null;
        if (!replyApplied) {
          const pts = scoreSolo(elapsedMs, puzzle.durationMs);
          setRemainingMs(frozenLeft);
          setResult({ status: 'correct', points: pts, elapsedMs });
          setPhase('done');
          recordOutcome(true, pts);
          if (soundRef.current) playCorrectSound();
          return;
        }

        const nextStep = step + 2;
        const nextFen = chess.fen();
        const nextLeft = Math.ceil((expectedMoves.length - nextStep) / 2);

        clearReplyTimer();
        replyTimerRef.current = window.setTimeout(() => {
          setFen(nextFen);
          setLastReply({ from: replyApplied.from, to: replyApplied.to });
          setSubmittedMove(null);
          setStep(nextStep);
          setMovesLeft(nextLeft);
          setPhase('playing');
          replyTimerRef.current = null;
        }, 220);
        return;
      }

      // Check alternate legal checkmate
      try {
        const chess = new Chess(fen);
        const applied = chess.move(promotion ? { from, to, promotion } : { from, to });
        if (applied && chess.isCheckmate()) {
          const pts = scoreSolo(elapsedMs, puzzle.durationMs);
          setRemainingMs(frozenLeft);
          setResult({ status: 'correct', points: pts, elapsedMs });
          setPhase('done');
          recordOutcome(true, pts);
          if (soundRef.current) playCorrectSound();
          return;
        }
      } catch {
        // Invalid falls through to wrong
      }

      setRemainingMs(frozenLeft);
      setResult({ status: 'wrong', points: 0, elapsedMs });
      setPhase('done');
      recordOutcome(false, 0);
      if (soundRef.current) playWrongSound();
    },
    [phase, puzzle, step, fen, clearReplyTimer, recordOutcome],
  );

  const resetView = useCallback(() => {
    clearReplyTimer();
    setPhase('idle');
    setPuzzle(null);
    setResult(null);
    setSubmittedMove(null);
    setLastReply(null);
  }, [clearReplyTimer]);

  return {
    loading,
    puzzle,
    puzzleNum,
    phase,
    fen,
    movesLeft,
    lastReply,
    submittedMove,
    result,
    remainingMs,
    stats,
    nextPuzzle: fetchNextPuzzle,
    submitMove: submitSoloMove,
    resetView,
  };
}

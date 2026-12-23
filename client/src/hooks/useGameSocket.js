import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { detectBrowserCountry } from '../utils/country.js';
import { loadMatchHistory, saveMatchToHistory } from '../utils/historyStorage.js';
import {
  loadSoundEnabled,
  playCorrectSound,
  playStepSound,
  playWrongSound,
  saveSoundEnabled,
} from '../utils/sounds.js';

const RATING_STORAGE_KEY = 'mate1_duel_rating';
const DEFAULT_RATING = 1200;
const DEFAULT_DURATION_MS = 15000;
const DEFAULT_TOTAL_PUZZLES = 5;

function loadStoredRating() {
  try {
    const raw = window.localStorage.getItem(RATING_STORAGE_KEY);
    if (!raw) return DEFAULT_RATING;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 100 || parsed > 3500) {
      return DEFAULT_RATING;
    }
    return Math.round(parsed);
  } catch {
    return DEFAULT_RATING;
  }
}

function saveStoredRating(rating) {
  try {
    window.localStorage.setItem(RATING_STORAGE_KEY, String(Math.round(rating)));
  } catch {
    // Ignore storage errors in private browsing modes.
  }
}

export function useGameSocket() {
  const socketRef = useRef(null);
  const ratingRef = useRef(loadStoredRating());
  const countryRef = useRef(detectBrowserCountry());
  const soundEnabledRef = useRef(loadSoundEnabled());
  const previousRatingRef = useRef(ratingRef.current);
  const opponentRatingRef = useRef(null);
  const opponentCountryRef = useRef(null);
  const puzzleDeadlineRef = useRef(0);
  const replyTimerRef = useRef(null);

  const [connected, setConnected] = useState(false);
  // 'idle' | 'queuing' | 'playing' | 'checking' | 'submitted' | 'intermission' | 'ended'
  const [phase, setPhase] = useState('idle');
  const [rating, setRating] = useState(ratingRef.current);
  const [country] = useState(countryRef.current);
  const [previousRating, setPreviousRating] = useState(ratingRef.current);
  const [roomId, setRoomId] = useState(null);
  const [initialFen, setInitialFen] = useState(null);
  const [fen, setFen] = useState(null);
  const [mateIn, setMateIn] = useState(1);
  const [movesLeft, setMovesLeft] = useState(1);
  const [lastReply, setLastReply] = useState(null);
  const [opponentRating, setOpponentRating] = useState(null);
  const [opponentCountry, setOpponentCountry] = useState(null);

  const [puzzleIndex, setPuzzleIndex] = useState(0);
  const [totalPuzzles, setTotalPuzzles] = useState(DEFAULT_TOTAL_PUZZLES);
  const [durationMs, setDurationMs] = useState(DEFAULT_DURATION_MS);
  const [remainingMs, setRemainingMs] = useState(DEFAULT_DURATION_MS);

  const [myScore, setMyScore] = useState(0);
  const [opponentScore, setOpponentScore] = useState(0);
  const [opponentDone, setOpponentDone] = useState(false);
  const [submittedMove, setSubmittedMove] = useState(null);
  const [moveAck, setMoveAck] = useState(null);
  const [puzzleOutcome, setPuzzleOutcome] = useState(null);
  const [puzzleHistory, setPuzzleHistory] = useState([]);
  const [roundResult, setRoundResult] = useState(null);
  const [savedMatches, setSavedMatches] = useState(() => loadMatchHistory());
  const [soundEnabled, setSoundEnabledState] = useState(soundEnabledRef.current);
  // const [presence, setPresence] = useState({ online: 0, topCountries: [] });
  const [waitSeconds, setWaitSeconds] = useState(0);

  const toggleSound = useCallback(() => {
    setSoundEnabledState((prev) => {
      const next = !prev;
      soundEnabledRef.current = next;
      saveSoundEnabled(next);
      return next;
    });
  }, []);

  const clearReplyTimer = useCallback(() => {
    if (replyTimerRef.current) {
      window.clearTimeout(replyTimerRef.current);
      replyTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    ratingRef.current = rating;
  }, [rating]);

  useEffect(() => {
    const socket = io({
      transports: ['websocket', 'polling'],
      autoConnect: true,
      query: countryRef.current ? { country: countryRef.current } : undefined,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setConnected(true);
    });

    /*
    socket.on('presence', (payload) => {
      if (payload && typeof payload.online === 'number') {
        setPresence({
          online: payload.online,
          topCountries: Array.isArray(payload.topCountries) ? payload.topCountries.slice(0, 3) : [],
        });
      }
    });
    */

    socket.on('disconnect', () => {
      clearReplyTimer();
      setConnected(false);
      setPhase((prev) => (prev === 'idle' || prev === 'ended' ? prev : 'idle'));
    });

    socket.on('match_found', (payload) => {
      clearReplyTimer();
      previousRatingRef.current = ratingRef.current;
      opponentRatingRef.current = payload.opponentRating;
      opponentCountryRef.current = payload.opponentCountry || null;
      setPreviousRating(ratingRef.current);
      setRoomId(payload.roomId);
      setOpponentRating(payload.opponentRating);
      setOpponentCountry(payload.opponentCountry || null);
      setTotalPuzzles(payload.totalPuzzles || DEFAULT_TOTAL_PUZZLES);
      setDurationMs(payload.puzzleDurationMs || DEFAULT_DURATION_MS);
      setMyScore(0);
      setOpponentScore(0);
      setPuzzleIndex(0);
      setPuzzleHistory([]);
      setRoundResult(null);
      setPuzzleOutcome(null);
      setMoveAck(null);
      setSubmittedMove(null);
      setLastReply(null);
      setOpponentDone(false);
    });

    socket.on('puzzle_start', (payload) => {
      clearReplyTimer();
      const dur = payload.durationMs || DEFAULT_DURATION_MS;
      const tier = payload.mateIn || 1;
      puzzleDeadlineRef.current = Date.now() + dur;
      setRoomId(payload.roomId);
      setPuzzleIndex(payload.puzzleIndex);
      setTotalPuzzles(payload.totalPuzzles || DEFAULT_TOTAL_PUZZLES);
      setMateIn(tier);
      setMovesLeft(tier);
      setDurationMs(dur);
      setRemainingMs(dur);
      setInitialFen(payload.fen);
      setFen(payload.fen);
      setLastReply(null);
      setMyScore(payload.myScore ?? 0);
      setOpponentScore(payload.opponentScore ?? 0);
      setOpponentDone(false);
      setSubmittedMove(null);
      setMoveAck(null);
      setPuzzleOutcome(null);
      setPhase('playing');
    });

    socket.on('move_reply', (payload) => {
      clearReplyTimer();
      if (soundEnabledRef.current) {
        playStepSound();
      }
      // Keep the player's move briefly visible, then animate the forced reply.
      if (payload.afterPlayerFen) {
        setFen(payload.afterPlayerFen);
      }
      replyTimerRef.current = window.setTimeout(() => {
        setFen(payload.fen);
        setLastReply(payload.reply || null);
        setSubmittedMove(null);
        setMovesLeft(payload.movesLeft ?? 1);
        setPhase((prev) => (prev === 'checking' || prev === 'playing' ? 'playing' : prev));
        replyTimerRef.current = null;
      }, 220);
    });

    socket.on('move_ack', (payload) => {
      clearReplyTimer();
      setMoveAck(payload);
      // Freeze timer at exact finish moment and award points/pip immediately.
      const left = Math.max(0, puzzleDeadlineRef.current - Date.now());
      setRemainingMs(left);
      if (typeof payload.myScore === 'number') {
        setMyScore(payload.myScore);
      }
      if (typeof payload.puzzleIndex === 'number') {
        setPuzzleHistory((prev) => {
          const next = [...prev];
          next[payload.puzzleIndex] = {
            ...(next[payload.puzzleIndex] || {}),
            puzzleIndex: payload.puzzleIndex,
            mateIn: payload.mateIn || 1,
            solution: payload.solution,
            myStatus: payload.outcome === 'correct' ? 'correct' : 'wrong',
            myPoints: payload.points || 0,
          };
          return next;
        });
      }
      if (soundEnabledRef.current) {
        if (payload.outcome === 'correct') {
          playCorrectSound();
        } else {
          playWrongSound();
        }
      }
      setPhase((prev) => (prev === 'intermission' || prev === 'ended' ? prev : 'submitted'));
    });

    socket.on('opponent_status', (payload) => {
      if (payload?.status === 'done') {
        setOpponentDone(true);
      }
    });

    socket.on('puzzle_over', (payload) => {
      clearReplyTimer();
      if (soundEnabledRef.current && payload.myResult?.status === 'timeout') {
        playWrongSound();
      }
      setPuzzleOutcome(payload);
      setMyScore(payload.myScore ?? 0);
      setOpponentScore(payload.opponentScore ?? 0);
      setRemainingMs(0);
      setPuzzleHistory((prev) => {
        const next = [...prev];
        next[payload.puzzleIndex] = {
          puzzleIndex: payload.puzzleIndex,
          mateIn: payload.mateIn || 1,
          solution: payload.solution,
          myStatus: payload.myResult?.status || 'timeout',
          myPoints: payload.myResult?.points || 0,
          opponentStatus: payload.opponentResult?.status || 'timeout',
          opponentPoints: payload.opponentResult?.points || 0,
        };
        return next;
      });
      setPhase('intermission');
    });

    socket.on('round_over', (payload) => {
      clearReplyTimer();
      const prevRating = previousRatingRef.current;
      setRoundResult(payload);
      if (typeof payload.myScore === 'number') setMyScore(payload.myScore);
      if (typeof payload.opponentScore === 'number') setOpponentScore(payload.opponentScore);
      if (Array.isArray(payload.history)) {
        setPuzzleHistory(payload.history);
      }
      if (typeof payload.newRating === 'number' && Number.isFinite(payload.newRating)) {
        setRating(payload.newRating);
        ratingRef.current = payload.newRating;
        saveStoredRating(payload.newRating);
      }
      const saved = saveMatchToHistory({
        id: `${Date.now()}-${Math.floor(Math.random() * 1e5)}`,
        playedAt: Date.now(),
        result: payload.result,
        reason: payload.reason,
        myScore: payload.myScore ?? 0,
        opponentScore: payload.opponentScore ?? 0,
        opponentRating: opponentRatingRef.current,
        opponentCountry: opponentCountryRef.current,
        previousRating: prevRating,
        newRating: payload.newRating,
        delta: payload.delta,
        history: Array.isArray(payload.history) ? payload.history : [],
      });
      if (saved.length > 0) {
        setSavedMatches(saved);
      }
      setPhase('ended');
    });

    return () => {
      clearReplyTimer();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [clearReplyTimer]);

  useEffect(() => {
    if (phase !== 'queuing') {
      setWaitSeconds(0);
      return undefined;
    }
    const started = Date.now();
    const timer = window.setInterval(() => {
      setWaitSeconds(Math.floor((Date.now() - started) / 1000));
    }, 250);
    return () => window.clearInterval(timer);
  }, [phase]);

  useEffect(() => {
    // Freeze the player's own timer the instant they finish (right or wrong).
    if (phase !== 'playing' && phase !== 'checking') {
      return undefined;
    }
    const timer = window.setInterval(() => {
      const left = Math.max(0, puzzleDeadlineRef.current - Date.now());
      setRemainingMs(left);
    }, 80);
    return () => window.clearInterval(timer);
  }, [phase, puzzleIndex]);

  const joinQueue = useCallback(() => {
    const socket = socketRef.current;
    if (!socket || !socket.connected) return;
    clearReplyTimer();
    setRoundResult(null);
    setPuzzleOutcome(null);
    setMoveAck(null);
    setSubmittedMove(null);
    setLastReply(null);
    setPuzzleHistory([]);
    setRoomId(null);
    setOpponentRating(null);
    setOpponentCountry(null);
    setMyScore(0);
    setOpponentScore(0);
    setOpponentDone(false);
    setWaitSeconds(0);
    setPhase('queuing');
    socket.emit('join_queue', { rating: ratingRef.current, country: countryRef.current });
  }, [clearReplyTimer]);

  const leaveQueue = useCallback(() => {
    const socket = socketRef.current;
    if (socket && socket.connected) {
      socket.emit('leave_queue');
    }
    setPhase('idle');
  }, []);

  const submitMove = useCallback(
    ({ from, to, promotion, resultFen }) => {
      const socket = socketRef.current;
      if (!socket || !socket.connected || !roomId || phase !== 'playing') return;
      setSubmittedMove({ from, to, promotion, resultFen });
      setLastReply(null);
      setPhase('checking');
      socket.emit(
        'submit_move',
        promotion
          ? { roomId, puzzleIndex, from, to, promotion }
          : { roomId, puzzleIndex, from, to },
      );
    },
    [phase, roomId, puzzleIndex],
  );

  return {
    connected,
    phase,
    rating,
    country,
    previousRating,
    roomId,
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
    // presence,
    waitSeconds,
    joinQueue,
    leaveQueue,
    submitMove,
  };
}

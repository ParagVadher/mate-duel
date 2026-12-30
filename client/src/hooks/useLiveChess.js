import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { detectBrowserCountry } from '../utils/country.js';
import { playCorrectSound, playStepSound, playWrongSound } from '../utils/sounds.js';

const LIVE_RATING_STORAGE_KEY = 'mate_duel_live_rating';
const DEFAULT_RATING = 1200;
const STARTING_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

function loadLiveRating() {
  try {
    const raw = Number(window.localStorage.getItem(LIVE_RATING_STORAGE_KEY));
    if (Number.isFinite(raw) && raw >= 100 && raw <= 3500) return Math.round(raw);
  } catch {
    // Ignore storage errors.
  }
  return DEFAULT_RATING;
}

function saveLiveRating(val) {
  try {
    window.localStorage.setItem(LIVE_RATING_STORAGE_KEY, String(Math.round(val)));
  } catch {
    // Ignore storage errors.
  }
}

export function useLiveChess(soundEnabled = true) {
  const socketRef = useRef(null);
  const soundRef = useRef(soundEnabled);
  const myColorRef = useRef(null);
  const lastSyncRef = useRef(0);

  soundRef.current = soundEnabled;

  const [connected, setConnected] = useState(false);
  const [phase, setPhase] = useState('idle'); // 'idle' | 'queuing' | 'playing' | 'ended'
  const [timeControl, setTimeControl] = useState('blitz');
  const [rating, setRating] = useState(loadLiveRating);
  const [country] = useState(detectBrowserCountry);

  const [roomId, setRoomId] = useState(null);
  const [myColor, setMyColor] = useState(null);
  const [fen, setFen] = useState(STARTING_FEN);
  const [turn, setTurn] = useState('w');
  const [lastMove, setLastMove] = useState(null);
  const [moves, setMoves] = useState([]);
  const [inCheck, setInCheck] = useState(false);
  const [whiteMs, setWhiteMs] = useState(180_000);
  const [blackMs, setBlackMs] = useState(180_000);
  const [opponentRating, setOpponentRating] = useState(null);
  const [opponentCountry, setOpponentCountry] = useState(null);
  const [timeControlLabel, setTimeControlLabel] = useState('3+2 Blitz');
  const [drawOfferIncoming, setDrawOfferIncoming] = useState(false);
  const [drawOfferSent, setDrawOfferSent] = useState(false);
  const [gameOver, setGameOver] = useState(null);
  const [waitSeconds, setWaitSeconds] = useState(0);

  useEffect(() => {
    const socket = io({
      transports: ['websocket', 'polling'],
      query: country ? { country } : undefined,
    });
    socketRef.current = socket;

    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => {
      setConnected(false);
      setPhase((prev) => (prev === 'queuing' ? 'idle' : prev));
    });

    socket.on('live_queued', () => {
      setPhase('queuing');
      setWaitSeconds(0);
    });

    socket.on('live_left_queue', () => {
      setPhase('idle');
      setWaitSeconds(0);
    });

    socket.on('live_match_found', (data) => {
      myColorRef.current = data.color;
      lastSyncRef.current = Date.now();
      setRoomId(data.roomId);
      setMyColor(data.color);
      setFen(data.fen);
      setTurn(data.turn || 'w');
      setLastMove(null);
      setMoves([]);
      setInCheck(false);
      setWhiteMs(data.whiteMs);
      setBlackMs(data.blackMs);
      setOpponentRating(data.opponentRating);
      setOpponentCountry(data.opponentCountry || null);
      setTimeControlLabel(data.timeControlLabel || '3+2 Blitz');
      setDrawOfferIncoming(false);
      setDrawOfferSent(false);
      setGameOver(null);
      setPhase('playing');
      if (soundRef.current) playStepSound();
    });

    socket.on('live_state', (data) => {
      lastSyncRef.current = Date.now();
      setFen(data.fen);
      setTurn(data.turn);
      setLastMove(data.lastMove || null);
      setMoves(Array.isArray(data.moves) ? data.moves : []);
      setInCheck(Boolean(data.inCheck));
      setWhiteMs(data.whiteMs);
      setBlackMs(data.blackMs);
      if (!data.drawOfferBy) {
        setDrawOfferIncoming(false);
        setDrawOfferSent(false);
      }
      if (soundRef.current) playStepSound();
    });

    socket.on('live_draw_offer', () => {
      setDrawOfferIncoming(true);
    });

    socket.on('live_draw_declined', () => {
      setDrawOfferSent(false);
    });

    socket.on('live_game_over', (data) => {
      setPhase('ended');
      setFen(data.fen || STARTING_FEN);
      setWhiteMs(data.whiteMs);
      setBlackMs(data.blackMs);
      setDrawOfferIncoming(false);
      setDrawOfferSent(false);
      setGameOver(data);
      if (typeof data.newRating === 'number') {
        setRating(data.newRating);
        saveLiveRating(data.newRating);
      }
      if (soundRef.current) {
        if (data.result === 'win') playCorrectSound();
        else if (data.result === 'loss') playWrongSound();
        else playStepSound();
      }
    });

    return () => {
      socket.emit('live_leave_queue');
      socket.disconnect();
      socketRef.current = null;
    };
  }, [country]);

  // Queue wait seconds ticker.
  useEffect(() => {
    if (phase !== 'queuing') return undefined;
    const t = setInterval(() => setWaitSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [phase]);

  // Smooth client-side clock interpolation between server syncs.
  useEffect(() => {
    if (phase !== 'playing') return undefined;
    const interval = setInterval(() => {
      const now = Date.now();
      const dt = Math.max(0, now - lastSyncRef.current);
      lastSyncRef.current = now;
      if (turn === 'w') {
        setWhiteMs((ms) => Math.max(0, ms - dt));
      } else {
        setBlackMs((ms) => Math.max(0, ms - dt));
      }
    }, 100);
    return () => clearInterval(interval);
  }, [phase, turn]);

  const joinQueue = useCallback(
    (tcOverride = null) => {
      const tc = tcOverride || timeControl;
      if (!socketRef.current?.connected) return;
      if (tcOverride) setTimeControl(tcOverride);
      setGameOver(null);
      setDrawOfferIncoming(false);
      setDrawOfferSent(false);
      socketRef.current.emit('live_join_queue', {
        rating,
        country,
        timeControl: tc,
      });
    },
    [rating, country, timeControl],
  );

  const leaveQueue = useCallback(() => {
    socketRef.current?.emit('live_leave_queue');
    setPhase('idle');
    setWaitSeconds(0);
  }, []);

  const submitMove = useCallback(
    ({ from, to, promotion }) => {
      if (!socketRef.current || !roomId || phase !== 'playing') return;
      socketRef.current.emit('live_move', {
        roomId,
        from,
        to,
        ...(promotion ? { promotion } : {}),
      });
    },
    [roomId, phase],
  );

  const resign = useCallback(() => {
    if (!socketRef.current || !roomId || phase !== 'playing') return;
    socketRef.current.emit('live_resign', { roomId });
  }, [roomId, phase]);

  const offerDraw = useCallback(() => {
    if (!socketRef.current || !roomId || phase !== 'playing' || drawOfferSent) return;
    setDrawOfferSent(true);
    socketRef.current.emit('live_offer_draw', { roomId });
  }, [roomId, phase, drawOfferSent]);

  const respondDraw = useCallback(
    (accept) => {
      if (!socketRef.current || !roomId || phase !== 'playing') return;
      setDrawOfferIncoming(false);
      socketRef.current.emit('live_respond_draw', { roomId, accept });
    },
    [roomId, phase],
  );

  return {
    connected,
    phase,
    timeControl,
    setTimeControl,
    timeControlLabel,
    rating,
    country,
    roomId,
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
  };
}

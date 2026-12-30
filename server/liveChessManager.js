import crypto from 'node:crypto';
import { Chess } from 'chess.js';
import { calculateMatchElo, sanitizeRating } from './elo.js';
import { sanitizeCountryCode } from './matchmaking.js';

export const LIVE_TIME_CONTROLS = {
  bullet: { id: 'bullet', label: '1+0 Bullet', baseMs: 60_000, incMs: 0 },
  blitz: { id: 'blitz', label: '3+2 Blitz', baseMs: 180_000, incMs: 2_000 },
  rapid: { id: 'rapid', label: '10+0 Rapid', baseMs: 600_000, incMs: 0 },
};

export function sanitizeTimeControl(raw) {
  if (typeof raw === 'string' && LIVE_TIME_CONTROLS[raw]) {
    return raw;
  }
  return 'blitz';
}

function getGameOverReasonFromBoard(chess) {
  if (chess.isCheckmate()) return 'checkmate';
  if (chess.isStalemate()) return 'stalemate';
  if (chess.isInsufficientMaterial()) return 'insufficient_material';
  if (chess.isThreefoldRepetition()) return 'repetition';
  if (chess.isDraw()) return 'fifty_move';
  return 'draw';
}

function formatPgnDate(date = new Date()) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}.${m}.${d}`;
}

export class LiveChessManager {
  constructor({ emitToSocket, now = () => Date.now(), rng = Math.random }) {
    this.emitToSocket = emitToSocket;
    this.now = now;
    this.rng = rng;

    this.queues = {
      bullet: [],
      blitz: [],
      rapid: [],
    };
    this.rooms = new Map(); // roomId -> room
    this.socketToRoom = new Map(); // socketId -> roomId
  }

  getQueueCounts() {
    return {
      bullet: this.queues.bullet.length,
      blitz: this.queues.blitz.length,
      rapid: this.queues.rapid.length,
    };
  }

  getActiveRoomCount() {
    return this.rooms.size;
  }

  isInGame(socketId) {
    return this.socketToRoom.has(socketId);
  }

  removeFromAllQueues(socketId) {
    let removed = false;
    for (const tc of Object.keys(this.queues)) {
      const idx = this.queues[tc].findIndex((e) => e.socketId === socketId);
      if (idx !== -1) {
        this.queues[tc].splice(idx, 1);
        removed = true;
      }
    }
    return removed;
  }

  enqueue(socketId, rawRating, rawCountry, rawTimeControl) {
    if (this.socketToRoom.has(socketId)) {
      return { status: 'in_game' };
    }

    const timeControl = sanitizeTimeControl(rawTimeControl);
    const rating = sanitizeRating(rawRating);
    const country = sanitizeCountryCode(rawCountry);

    this.removeFromAllQueues(socketId);
    const queue = this.queues[timeControl];

    if (queue.length > 0) {
      const opponent = queue.shift();
      if (opponent.socketId === socketId) {
        queue.push(opponent);
        return { status: 'already_queued', timeControl };
      }
      const room = this.createRoom(opponent, { socketId, rating, country }, timeControl);
      return { status: 'matched', roomId: room.id, timeControl };
    }

    queue.push({ socketId, rating, country, joinedAt: this.now() });
    this.emitToSocket(socketId, 'live_queued', { timeControl });
    return { status: 'queued', timeControl };
  }

  dequeue(socketId) {
    const removed = this.removeFromAllQueues(socketId);
    if (removed) {
      this.emitToSocket(socketId, 'live_left_queue', {});
    }
    return removed;
  }

  createRoom(playerA, playerB, timeControl) {
    const tc = LIVE_TIME_CONTROLS[sanitizeTimeControl(timeControl)];
    const aIsWhite = this.rng() < 0.5;
    const white = aIsWhite ? playerA : playerB;
    const black = aIsWhite ? playerB : playerA;

    const chess = new Chess();
    chess.header('Event', `Mate Duel Live ${tc.label}`);
    chess.header('Site', 'https://chess.parag.uk');
    chess.header('Date', formatPgnDate(new Date(this.now())));
    chess.header('White', 'White');
    chess.header('Black', 'Black');
    chess.header('WhiteElo', String(white.rating));
    chess.header('BlackElo', String(black.rating));
    chess.header('TimeControl', `${Math.round(tc.baseMs / 1000)}+${Math.round(tc.incMs / 1000)}`);

    const room = {
      id: `live-${crypto.randomBytes(6).toString('hex')}`,
      timeControl: tc.id,
      baseMs: tc.baseMs,
      incMs: tc.incMs,
      chess,
      white,
      black,
      whiteMs: tc.baseMs,
      blackMs: tc.baseMs,
      lastTurnAt: this.now(),
      firstMoveMade: false,
      moves: [],
      drawOfferBy: null, // 'w' | 'b' | null
      timeoutTimer: null,
      ended: false,
    };

    this.rooms.set(room.id, room);
    this.socketToRoom.set(white.socketId, room.id);
    this.socketToRoom.set(black.socketId, room.id);

    const startFen = chess.fen();
    this.emitToSocket(white.socketId, 'live_match_found', {
      roomId: room.id,
      color: 'w',
      fen: startFen,
      timeControl: tc.id,
      timeControlLabel: tc.label,
      baseMs: tc.baseMs,
      incMs: tc.incMs,
      whiteMs: room.whiteMs,
      blackMs: room.blackMs,
      whiteRating: white.rating,
      blackRating: black.rating,
      opponentRating: black.rating,
      opponentCountry: black.country || null,
      turn: 'w',
    });

    this.emitToSocket(black.socketId, 'live_match_found', {
      roomId: room.id,
      color: 'b',
      fen: startFen,
      timeControl: tc.id,
      timeControlLabel: tc.label,
      baseMs: tc.baseMs,
      incMs: tc.incMs,
      whiteMs: room.whiteMs,
      blackMs: room.blackMs,
      whiteRating: white.rating,
      blackRating: black.rating,
      opponentRating: white.rating,
      opponentCountry: white.country || null,
      turn: 'w',
    });

    this.scheduleTimeout(room);
    return room;
  }

  getPlayerColor(room, socketId) {
    if (room.white.socketId === socketId) return 'w';
    if (room.black.socketId === socketId) return 'b';
    return null;
  }

  clearRoomTimer(room) {
    if (room.timeoutTimer) {
      clearTimeout(room.timeoutTimer);
      room.timeoutTimer = null;
    }
  }

  scheduleTimeout(room) {
    this.clearRoomTimer(room);
    if (room.ended) return;

    const turn = room.chess.turn();
    const remainingMs = turn === 'w' ? room.whiteMs : room.blackMs;
    const delay = Math.max(0, Math.ceil(remainingMs));

    room.timeoutTimer = setTimeout(() => {
      if (room.ended) return;
      if (turn === 'w') room.whiteMs = 0;
      else room.blackMs = 0;

      const winnerColor = turn === 'w' ? 'b' : 'w';
      this.finishRoom(room, winnerColor, 'timeout');
    }, delay);
  }

  submitMove(socketId, payload) {
    const roomId = this.socketToRoom.get(socketId);
    if (!roomId || (payload.roomId && payload.roomId !== roomId)) {
      return { ok: false, reason: 'not_in_room' };
    }
    const room = this.rooms.get(roomId);
    if (!room || room.ended) {
      return { ok: false, reason: 'game_ended' };
    }

    const color = this.getPlayerColor(room, socketId);
    if (!color || room.chess.turn() !== color) {
      return { ok: false, reason: 'not_your_turn' };
    }

    const now = this.now();
    // Deduct elapsed clock time since last turn switch (clocks start running immediately).
    const elapsed = Math.max(0, now - room.lastTurnAt);
    if (color === 'w') {
      room.whiteMs = Math.max(0, room.whiteMs - elapsed);
      if (room.whiteMs <= 0) {
        this.finishRoom(room, 'b', 'timeout');
        return { ok: false, reason: 'timeout' };
      }
    } else {
      room.blackMs = Math.max(0, room.blackMs - elapsed);
      if (room.blackMs <= 0) {
        this.finishRoom(room, 'w', 'timeout');
        return { ok: false, reason: 'timeout' };
      }
    }

    let applied;
    try {
      applied = room.chess.move({
        from: payload.from,
        to: payload.to,
        promotion: payload.promotion || undefined,
      });
    } catch {
      return { ok: false, reason: 'illegal_move' };
    }

    if (!applied) {
      return { ok: false, reason: 'illegal_move' };
    }

    // Add increment after valid move.
    if (color === 'w') room.whiteMs += room.incMs;
    else room.blackMs += room.incMs;

    room.firstMoveMade = true;
    room.lastTurnAt = now;

    // Clear any pending draw offer once a move is played.
    if (room.drawOfferBy) {
      room.drawOfferBy = null;
    }

    const moveRecord = {
      ply: room.moves.length + 1,
      moveNumber: Math.floor(room.moves.length / 2) + 1,
      color: applied.color,
      san: applied.san,
      from: applied.from,
      to: applied.to,
      promotion: applied.promotion || undefined,
    };
    room.moves.push(moveRecord);

    const statePayload = {
      roomId: room.id,
      fen: room.chess.fen(),
      turn: room.chess.turn(),
      lastMove: { from: applied.from, to: applied.to, san: applied.san },
      move: moveRecord,
      moves: room.moves,
      whiteMs: Math.round(room.whiteMs),
      blackMs: Math.round(room.blackMs),
      inCheck: room.chess.isCheck(),
      drawOfferBy: null,
    };

    this.emitToSocket(room.white.socketId, 'live_state', statePayload);
    this.emitToSocket(room.black.socketId, 'live_state', statePayload);

    if (room.chess.isGameOver()) {
      const reason = getGameOverReasonFromBoard(room.chess);
      const winnerColor = reason === 'checkmate' ? color : null;
      this.finishRoom(room, winnerColor, reason);
      return { ok: true, gameOver: true };
    }

    this.scheduleTimeout(room);
    return { ok: true };
  }

  resign(socketId, roomId) {
    const activeId = this.socketToRoom.get(socketId);
    if (!activeId || (roomId && roomId !== activeId)) return false;
    const room = this.rooms.get(activeId);
    if (!room || room.ended) return false;

    const color = this.getPlayerColor(room, socketId);
    if (!color) return false;
    const winnerColor = color === 'w' ? 'b' : 'w';
    this.finishRoom(room, winnerColor, 'resign');
    return true;
  }

  offerDraw(socketId, roomId) {
    const activeId = this.socketToRoom.get(socketId);
    if (!activeId || (roomId && roomId !== activeId)) return false;
    const room = this.rooms.get(activeId);
    if (!room || room.ended) return false;

    const color = this.getPlayerColor(room, socketId);
    if (!color || room.drawOfferBy === color) return false;

    room.drawOfferBy = color;
    const oppSocket = color === 'w' ? room.black.socketId : room.white.socketId;
    this.emitToSocket(oppSocket, 'live_draw_offer', { by: color, roomId: room.id });
    return true;
  }

  respondDraw(socketId, roomId, accept) {
    const activeId = this.socketToRoom.get(socketId);
    if (!activeId || (roomId && roomId !== activeId)) return false;
    const room = this.rooms.get(activeId);
    if (!room || room.ended || !room.drawOfferBy) return false;

    const color = this.getPlayerColor(room, socketId);
    if (!color || room.drawOfferBy === color) return false;

    const offererSocket = room.drawOfferBy === 'w' ? room.white.socketId : room.black.socketId;
    room.drawOfferBy = null;

    if (accept) {
      this.finishRoom(room, null, 'agreement');
    } else {
      this.emitToSocket(offererSocket, 'live_draw_declined', { roomId: room.id });
    }
    return true;
  }

  handleDisconnect(socketId) {
    this.removeFromAllQueues(socketId);
    const roomId = this.socketToRoom.get(socketId);
    if (!roomId) return false;
    const room = this.rooms.get(roomId);
    if (!room || room.ended) {
      this.socketToRoom.delete(socketId);
      return false;
    }

    const color = this.getPlayerColor(room, socketId);
    const winnerColor = color === 'w' ? 'b' : 'w';
    this.finishRoom(room, winnerColor, 'disconnect');
    return true;
  }

  finishRoom(room, winnerColor, reason) {
    if (room.ended) return;
    room.ended = true;
    this.clearRoomTimer(room);

    const pgnResult = winnerColor === 'w' ? '1-0' : winnerColor === 'b' ? '0-1' : '1/2-1/2';
    room.chess.header('Result', pgnResult);
    const pgn = room.chess.pgn();
    const finalFen = room.chess.fen();

    const scoreWhite = winnerColor === 'w' ? 1 : winnerColor === 'b' ? 0 : 0.5;
    const elo = calculateMatchElo(room.white.rating, room.black.rating, scoreWhite);

    const whiteResult = winnerColor === 'w' ? 'win' : winnerColor === 'b' ? 'loss' : 'draw';
    const blackResult = winnerColor === 'b' ? 'win' : winnerColor === 'w' ? 'loss' : 'draw';

    const whiteReason =
      reason === 'disconnect' && winnerColor === 'w' ? 'opponent_disconnected' : reason;
    const blackReason =
      reason === 'disconnect' && winnerColor === 'b' ? 'opponent_disconnected' : reason;

    this.emitToSocket(room.white.socketId, 'live_game_over', {
      roomId: room.id,
      result: whiteResult,
      reason: whiteReason,
      winnerColor,
      previousRating: room.white.rating,
      newRating: elo.playerA.newRating,
      delta: elo.playerA.delta,
      opponentNewRating: elo.playerB.newRating,
      whiteMs: Math.round(room.whiteMs),
      blackMs: Math.round(room.blackMs),
      fen: finalFen,
      pgn,
    });

    this.emitToSocket(room.black.socketId, 'live_game_over', {
      roomId: room.id,
      result: blackResult,
      reason: blackReason,
      winnerColor,
      previousRating: room.black.rating,
      newRating: elo.playerB.newRating,
      delta: elo.playerB.delta,
      opponentNewRating: elo.playerA.newRating,
      whiteMs: Math.round(room.whiteMs),
      blackMs: Math.round(room.blackMs),
      fen: finalFen,
      pgn,
    });

    this.socketToRoom.delete(room.white.socketId);
    this.socketToRoom.delete(room.black.socketId);
    this.rooms.delete(room.id);
  }

  clearAll() {
    for (const room of this.rooms.values()) {
      this.clearRoomTimer(room);
    }
    this.rooms.clear();
    this.socketToRoom.clear();
    this.queues = { bullet: [], blitz: [], rapid: [] };
  }
}

import crypto from 'node:crypto';
import { Chess } from 'chess.js';
import { calculateMatchElo } from './elo.js';
import { getRandomPuzzles } from './puzzles.js';

export const DEFAULT_TOTAL_PUZZLES = 5;
export const DEFAULT_PUZZLE_DURATION_MS = 15000;
export const DURATION_BY_MATE_IN = {
  1: 15000,
  2: 25000,
  3: 35000,
};
export const DEFAULT_INTERMISSION_MS = 2400;
export const DEFAULT_FINAL_PAUSE_MS = 1600;
export const BASE_CORRECT_POINTS = 10;
export const MAX_SPEED_BONUS_POINTS = 10;

export function calculatePuzzleScore(elapsedMs, durationMs = DEFAULT_PUZZLE_DURATION_MS) {
  const clampedElapsed = Math.max(0, Math.min(durationMs, elapsedMs));
  const remainingRatio = (durationMs - clampedElapsed) / durationMs;
  return BASE_CORRECT_POINTS + Math.round(MAX_SPEED_BONUS_POINTS * remainingRatio);
}

function parseUci(uci) {
  if (typeof uci !== 'string' || uci.length < 4) return null;
  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  const promotion = uci.length >= 5 ? uci[4] : undefined;
  return promotion ? { from, to, promotion } : { from, to };
}

export class GameManager {
  constructor({
    emitToSocket,
    pickPuzzles = getRandomPuzzles,
    totalPuzzles = DEFAULT_TOTAL_PUZZLES,
    puzzleDurationMs = null, // optional fixed override for tests
    intermissionMs = DEFAULT_INTERMISSION_MS,
    finalPauseMs = DEFAULT_FINAL_PAUSE_MS,
    botMinDelayMs = 3000,
    botMaxDelayMs = 13500,
    botAccuracy = 0.8,
    rng = Math.random,
    now = () => Date.now(),
  }) {
    this.emitToSocket = emitToSocket;
    this.pickPuzzles = pickPuzzles;
    this.totalPuzzles = totalPuzzles;
    this.puzzleDurationMs = puzzleDurationMs;
    this.intermissionMs = intermissionMs;
    this.finalPauseMs = finalPauseMs;
    this.botMinDelayMs = botMinDelayMs;
    this.botMaxDelayMs = botMaxDelayMs;
    this.botAccuracy = botAccuracy;
    this.rng = rng;
    this.now = now;

    /** @type {Map<string, object>} */
    this.rooms = new Map();
    /** @type {Map<string, string>} */
    this.socketToRoom = new Map();
  }

  getDurationForPuzzle(puzzle) {
    if (typeof this.puzzleDurationMs === 'number') {
      return this.puzzleDurationMs;
    }
    return DURATION_BY_MATE_IN[puzzle?.mateIn] || DEFAULT_PUZZLE_DURATION_MS;
  }

  isInGame(socketId) {
    return this.socketToRoom.has(socketId);
  }

  createHumanRoom(playerA, playerB) {
    const puzzles = this.pickPuzzles(this.totalPuzzles);
    const room = this.initRoom(
      [
        { id: playerA.socketId, rating: playerA.rating, country: playerA.country || null, isBot: false, score: 0 },
        { id: playerB.socketId, rating: playerB.rating, country: playerB.country || null, isBot: false, score: 0 },
      ],
      puzzles,
      null,
    );

    this.rooms.set(room.id, room);
    this.socketToRoom.set(playerA.socketId, room.id);
    this.socketToRoom.set(playerB.socketId, room.id);

    this.emitMatchFound(room);
    this.startNextPuzzle(room);
    return room;
  }

  createBotRoom(player, bot) {
    const puzzles = this.pickPuzzles(this.totalPuzzles);
    const botConfig = {
      id: bot.id,
      delayMs: bot.delayMs,
      accuracy: typeof bot.accuracy === 'number' ? bot.accuracy : this.botAccuracy,
    };

    const room = this.initRoom(
      [
        { id: player.socketId, rating: player.rating, country: player.country || null, isBot: false, score: 0 },
        { id: bot.id, rating: bot.rating, country: bot.country || null, isBot: true, score: 0 },
      ],
      puzzles,
      botConfig,
    );

    this.rooms.set(room.id, room);
    this.socketToRoom.set(player.socketId, room.id);

    this.emitMatchFound(room);
    this.startNextPuzzle(room);
    return room;
  }

  initRoom(players, puzzles, botConfig) {
    return {
      id: crypto.randomUUID(),
      players,
      puzzles,
      totalPuzzles: puzzles.length,
      currentIndex: -1,
      currentDurationMs: DEFAULT_PUZZLE_DURATION_MS,
      phase: 'starting', // 'starting' | 'playing' | 'intermission' | 'finished'
      status: 'active',
      puzzleStartedAt: 0,
      playerProgress: new Map(), // playerId -> { step, fen }
      submissions: new Map(), // playerId -> { status, points, elapsedMs, san }
      history: [],
      botConfig,
      puzzleTimer: null,
      botTimer: null,
      nextPuzzleTimer: null,
      createdAt: this.now(),
    };
  }

  emitMatchFound(room) {
    for (const player of room.players) {
      if (player.isBot) continue;
      const opponent = room.players.find((p) => p.id !== player.id);
      this.emitToSocket(player.id, 'match_found', {
        roomId: room.id,
        opponentRating: opponent.rating,
        opponentCountry: opponent.country || null,
        totalPuzzles: room.totalPuzzles,
        puzzleDurationMs: this.puzzleDurationMs || DEFAULT_PUZZLE_DURATION_MS,
      });
    }
  }

  startNextPuzzle(room) {
    if (room.status !== 'active') return;

    this.clearRoundTimers(room);
    room.currentIndex += 1;

    if (room.currentIndex >= room.totalPuzzles) {
      this.finishMatchByScore(room);
      return;
    }

    const puzzle = room.puzzles[room.currentIndex];
    const mateIn = puzzle.mateIn || 1;
    const durationMs = this.getDurationForPuzzle(puzzle);

    room.currentDurationMs = durationMs;
    room.phase = 'playing';
    room.puzzleStartedAt = this.now();
    room.submissions = new Map();
    room.playerProgress = new Map();

    for (const player of room.players) {
      room.playerProgress.set(player.id, { step: 0, fen: puzzle.fen });
      if (player.isBot) continue;
      const opponent = room.players.find((p) => p.id !== player.id);
      this.emitToSocket(player.id, 'puzzle_start', {
        roomId: room.id,
        puzzleIndex: room.currentIndex,
        totalPuzzles: room.totalPuzzles,
        mateIn,
        fen: puzzle.fen,
        durationMs,
        myScore: player.score,
        opponentScore: opponent.score,
      });
    }

    room.puzzleTimer = setTimeout(() => {
      if (room.status !== 'active' || room.phase !== 'playing') return;
      this.resolveCurrentPuzzle(room);
    }, durationMs);

    if (room.botConfig) {
      const botPlayer = room.players.find((p) => p.isBot);
      if (botPlayer) {
        const useInitialDelay =
          room.currentIndex === 0 && typeof room.botConfig.delayMs === 'number';
        const maxBotDelay = Math.max(this.botMinDelayMs + 100, durationMs - 1500);
        const rawDelay = useInitialDelay
          ? room.botConfig.delayMs
          : Math.round(
              this.botMinDelayMs +
                this.rng() * (Math.min(this.botMaxDelayMs, maxBotDelay) - this.botMinDelayMs),
            );
        const clampedDelay = Math.max(10, Math.min(durationMs - 50, rawDelay));
        const expectedIndex = room.currentIndex;

        room.botTimer = setTimeout(() => {
          if (
            room.status !== 'active' ||
            room.phase !== 'playing' ||
            room.currentIndex !== expectedIndex
          ) {
            return;
          }
          const isCorrect = this.rng() < room.botConfig.accuracy;
          this.recordBotSubmission(room, botPlayer, isCorrect);
        }, clampedDelay);
      }
    }
  }

  recordBotSubmission(room, botPlayer, isCorrect) {
    if (room.submissions.has(botPlayer.id)) return;

    const elapsedMs = Math.max(
      0,
      Math.min(room.currentDurationMs, this.now() - room.puzzleStartedAt),
    );
    const points = isCorrect ? calculatePuzzleScore(elapsedMs, room.currentDurationMs) : 0;
    const puzzle = room.puzzles[room.currentIndex];

    botPlayer.score += points;
    room.submissions.set(botPlayer.id, {
      status: isCorrect ? 'correct' : 'wrong',
      points,
      elapsedMs,
      san: isCorrect ? puzzle.solution : null,
    });

    const opponent = room.players.find((p) => p.id !== botPlayer.id);
    if (opponent && !opponent.isBot && !room.submissions.has(opponent.id)) {
      this.emitToSocket(opponent.id, 'opponent_status', {
        puzzleIndex: room.currentIndex,
        status: 'done',
      });
    }

    if (room.submissions.size >= room.players.length) {
      this.resolveCurrentPuzzle(room);
    }
  }

  submitMove(socketId, payload = {}) {
    const roomId = this.socketToRoom.get(socketId);
    if (!roomId) return { ignored: true };

    const room = this.rooms.get(roomId);
    if (!room || room.status !== 'active' || room.phase !== 'playing') {
      return { ignored: true };
    }

    if (payload.roomId && payload.roomId !== roomId) {
      return { ignored: true };
    }

    if (
      typeof payload.puzzleIndex === 'number' &&
      payload.puzzleIndex !== room.currentIndex
    ) {
      return { ignored: true };
    }

    const player = room.players.find((p) => p.id === socketId);
    const opponent = room.players.find((p) => p.id !== socketId);
    if (!player || !opponent) return { ignored: true };

    if (room.submissions.has(player.id)) {
      return { ignored: true };
    }

    const puzzle = room.puzzles[room.currentIndex];
    const progress = room.playerProgress.get(player.id) || { step: 0, fen: puzzle.fen };
    const { from, to, promotion } = payload;
    const submittedUci = `${from || ''}${to || ''}${promotion || ''}`;
    const expectedMoves = Array.isArray(puzzle.moves) ? puzzle.moves : [];
    const expectedUci = expectedMoves[progress.step];

    // Fast path: exact match against pre-verified winning line (O(1)).
    if (expectedUci && submittedUci === expectedUci) {
      const isFinalMove = progress.step >= expectedMoves.length - 1;
      if (isFinalMove) {
        return this.completePlayerPuzzle(room, player, opponent, true, puzzle.solution);
      }

      // Apply player's move and the opponent's forced reply for this player.
      const chess = new Chess(progress.fen);
      const playerApplied = chess.move(parseUci(expectedUci));
      if (!playerApplied) {
        return this.completePlayerPuzzle(room, player, opponent, false, null, 'invalid');
      }
      if (chess.isCheckmate()) {
        return this.completePlayerPuzzle(room, player, opponent, true, playerApplied.san);
      }

      const afterPlayerFen = chess.fen();
      const replyUci = expectedMoves[progress.step + 1];
      const replyMove = parseUci(replyUci);
      const replyApplied = replyMove ? chess.move(replyMove) : null;

      if (!replyApplied) {
        return this.completePlayerPuzzle(room, player, opponent, true, puzzle.solution);
      }

      const nextStep = progress.step + 2;
      const nextFen = chess.fen();
      room.playerProgress.set(player.id, { step: nextStep, fen: nextFen });

      const movesLeft = Math.ceil((expectedMoves.length - nextStep) / 2);
      this.emitToSocket(player.id, 'move_reply', {
        puzzleIndex: room.currentIndex,
        afterPlayerFen,
        reply: {
          from: replyApplied.from,
          to: replyApplied.to,
          promotion: replyApplied.promotion || undefined,
          san: replyApplied.san,
        },
        fen: nextFen,
        movesLeft,
      });

      return { outcome: 'continue', movesLeft, fen: nextFen };
    }

    // Fallback check: allow alternate legal checkmates via chess.js.
    const chess = new Chess(progress.fen);
    let appliedMove = null;
    try {
      const moveInput = promotion ? { from, to, promotion } : { from, to };
      appliedMove = chess.move(moveInput);
    } catch {
      appliedMove = null;
    }

    if (appliedMove && chess.isCheckmate()) {
      return this.completePlayerPuzzle(room, player, opponent, true, appliedMove.san);
    }

    const wrongFirstMove =
      appliedMove && progress.step === 0 ? { from: appliedMove.from, to: appliedMove.to } : null;

    return this.completePlayerPuzzle(
      room,
      player,
      opponent,
      false,
      null,
      appliedMove ? 'wrong' : 'invalid',
      wrongFirstMove,
    );
  }

  completePlayerPuzzle(room, player, opponent, isCorrect, san, failOutcome = 'wrong', wrongFirstMove = null) {
    const elapsedMs = Math.max(
      0,
      Math.min(room.currentDurationMs, this.now() - room.puzzleStartedAt),
    );
    const points = isCorrect ? calculatePuzzleScore(elapsedMs, room.currentDurationMs) : 0;

    player.score += points;
    room.submissions.set(player.id, {
      status: isCorrect ? 'correct' : 'wrong',
      points,
      elapsedMs,
      san: isCorrect ? san : null,
      wrongFirstMove,
    });

    const puzzle = room.puzzles[room.currentIndex];
    const mateIn = puzzle.mateIn || 1;
    const firstMoveUci = Array.isArray(puzzle.moves) && puzzle.moves[0] ? puzzle.moves[0] : null;

    this.emitToSocket(player.id, 'move_ack', {
      puzzleIndex: room.currentIndex,
      outcome: isCorrect ? 'correct' : failOutcome,
      points,
      elapsedMs,
      myScore: player.score,
      mateIn,
      solution: puzzle.solution,
      firstMoveUci,
    });

    if (!opponent.isBot && !room.submissions.has(opponent.id)) {
      this.emitToSocket(opponent.id, 'opponent_status', {
        puzzleIndex: room.currentIndex,
        status: 'done',
      });
    }

    if (room.submissions.size >= room.players.length) {
      this.resolveCurrentPuzzle(room);
    }

    return {
      outcome: isCorrect ? 'correct' : 'wrong',
      points,
      elapsedMs,
    };
  }

  resolveCurrentPuzzle(room) {
    if (room.status !== 'active' || room.phase !== 'playing') return;
    room.phase = 'intermission';
    this.clearRoundTimers(room);

    const puzzle = room.puzzles[room.currentIndex];
    const resultsByPlayer = new Map();
    const mateIn = puzzle.mateIn || 1;
    const solutionText = puzzle.solution;
    const firstMoveUci = Array.isArray(puzzle.moves) && puzzle.moves[0] ? puzzle.moves[0] : null;

    for (const player of room.players) {
      const existing = room.submissions.get(player.id);
      if (existing) {
        resultsByPlayer.set(player.id, {
          status: existing.status,
          points: existing.points,
          elapsedMs: existing.elapsedMs,
        });
      } else {
        resultsByPlayer.set(player.id, {
          status: 'timeout',
          points: 0,
          elapsedMs: room.currentDurationMs,
        });
      }
    }

    room.history.push({
      puzzleIndex: room.currentIndex,
      mateIn,
      fen: puzzle.fen,
      firstMoveUci,
      solution: solutionText,
      wrongFirstMoves: {
        [room.players[0].id]: room.submissions.get(room.players[0].id)?.wrongFirstMove || null,
        [room.players[1].id]: room.submissions.get(room.players[1].id)?.wrongFirstMove || null,
      },
      results: {
        [room.players[0].id]: resultsByPlayer.get(room.players[0].id),
        [room.players[1].id]: resultsByPlayer.get(room.players[1].id),
      },
    });

    const isLastPuzzle = room.currentIndex >= room.totalPuzzles - 1;
    const nextInMs = isLastPuzzle ? this.finalPauseMs : this.intermissionMs;

    for (const player of room.players) {
      if (player.isBot) continue;
      const opponent = room.players.find((p) => p.id !== player.id);
      this.emitToSocket(player.id, 'puzzle_over', {
        puzzleIndex: room.currentIndex,
        totalPuzzles: room.totalPuzzles,
        mateIn,
        solution: solutionText,
        firstMoveUci,
        myResult: resultsByPlayer.get(player.id),
        opponentResult: resultsByPlayer.get(opponent.id),
        myScore: player.score,
        opponentScore: opponent.score,
        nextInMs,
        isLastPuzzle,
      });
    }

    room.nextPuzzleTimer = setTimeout(() => {
      if (room.status !== 'active') return;
      if (isLastPuzzle) {
        this.finishMatchByScore(room);
      } else {
        this.startNextPuzzle(room);
      }
    }, nextInMs);
  }

  finishMatchByScore(room) {
    if (room.status !== 'active') return;
    const [pA, pB] = room.players;

    if (pA.score > pB.score) {
      this.finishRoom(room, pA.id, pB.id, 'higher_score', 'lower_score', false);
    } else if (pB.score > pA.score) {
      this.finishRoom(room, pB.id, pA.id, 'higher_score', 'lower_score', false);
    } else {
      this.finishRoom(room, pA.id, pB.id, 'tie', 'tie', true);
    }
  }

  handleDisconnect(socketId) {
    const roomId = this.socketToRoom.get(socketId);
    if (!roomId) return false;

    const room = this.rooms.get(roomId);
    if (!room || room.status !== 'active') {
      this.socketToRoom.delete(socketId);
      return false;
    }

    const opponent = room.players.find((p) => p.id !== socketId);
    if (opponent) {
      this.finishRoom(room, opponent.id, socketId, 'opponent_disconnected', 'disconnect', false);
    } else {
      this.cleanupRoom(room);
    }
    return true;
  }

  finishRoom(room, playerAId, playerBId, reasonA, reasonB, isDraw = false) {
    if (room.status !== 'active') return;
    room.status = 'finished';
    room.phase = 'finished';

    const playerA = room.players.find((p) => p.id === playerAId);
    const playerB = room.players.find((p) => p.id === playerBId);

    const historySnapshot = [...room.history];
    this.cleanupRoom(room);

    if (!playerA || !playerB) return;

    const scoreA = isDraw ? 0.5 : 1;
    const elo = calculateMatchElo(playerA.rating, playerB.rating, scoreA);

    const buildHistoryFor = (selfId, oppId) =>
      historySnapshot.map((item) => ({
        puzzleIndex: item.puzzleIndex,
        mateIn: item.mateIn,
        fen: item.fen,
        firstMoveUci: item.firstMoveUci,
        solution: item.solution,
        myStatus: item.results[selfId]?.status || 'timeout',
        myPoints: item.results[selfId]?.points || 0,
        myFirstWrongMove: item.wrongFirstMoves?.[selfId] || null,
        opponentStatus: item.results[oppId]?.status || 'timeout',
        opponentPoints: item.results[oppId]?.points || 0,
      }));

    if (!playerA.isBot) {
      this.emitToSocket(playerA.id, 'round_over', {
        result: isDraw ? 'draw' : 'win',
        reason: reasonA,
        myScore: playerA.score,
        opponentScore: playerB.score,
        newRating: elo.playerA.newRating,
        delta: elo.playerA.delta,
        history: buildHistoryFor(playerA.id, playerB.id),
      });
    }

    if (!playerB.isBot) {
      this.emitToSocket(playerB.id, 'round_over', {
        result: isDraw ? 'draw' : 'loss',
        reason: reasonB,
        myScore: playerB.score,
        opponentScore: playerA.score,
        newRating: elo.playerB.newRating,
        delta: elo.playerB.delta,
        history: buildHistoryFor(playerB.id, playerA.id),
      });
    }
  }

  clearRoundTimers(room) {
    if (room.puzzleTimer) {
      clearTimeout(room.puzzleTimer);
      room.puzzleTimer = null;
    }
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
    if (room.nextPuzzleTimer) {
      clearTimeout(room.nextPuzzleTimer);
      room.nextPuzzleTimer = null;
    }
  }

  cleanupRoom(room) {
    this.clearRoundTimers(room);
    for (const player of room.players) {
      if (!player.isBot && this.socketToRoom.get(player.id) === room.id) {
        this.socketToRoom.delete(player.id);
      }
    }
    this.rooms.delete(room.id);
  }

  getActiveRoomCount() {
    return this.rooms.size;
  }

  clearAll() {
    for (const room of this.rooms.values()) {
      this.clearRoundTimers(room);
    }
    this.rooms.clear();
    this.socketToRoom.clear();
  }
}

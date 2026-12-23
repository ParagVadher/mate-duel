import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { calculateMatchElo, DEFAULT_RATING, sanitizeRating } from '../server/elo.js';
import { calculatePuzzleScore, DURATION_BY_MATE_IN, GameManager } from '../server/gameManager.js';
import { MatchmakingQueue, sanitizeCountryCode } from '../server/matchmaking.js';
import { getPuzzleBreakdown, getRandomPuzzles } from '../server/puzzles.js';

const ALL_PUZZLES = JSON.parse(
  fs.readFileSync(new URL('../server/puzzles.json', import.meta.url), 'utf8'),
);
const SAMPLE_M2 = ALL_PUZZLES.find((p) => p.mateIn === 2);
const SAMPLE_M3 = ALL_PUZZLES.find((p) => p.mateIn === 3);

function createRecorder() {
  const events = [];
  return {
    events,
    emitToSocket(socketId, event, payload) {
      events.push({ socketId, event, payload });
    },
    forSocket(socketId, event) {
      return events.filter((e) => e.socketId === socketId && (!event || e.event === event));
    },
  };
}

function parseUci(uci) {
  return uci.length >= 5
    ? { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }
    : { from: uci.slice(0, 2), to: uci.slice(2, 4) };
}

const BACK_RANK_WHITE = {
  id: 7,
  mateIn: 1,
  fen: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1',
  moves: ['d1d8'],
  solution: 'Rd8#',
};
const PROMO_WHITE = {
  id: 29,
  mateIn: 1,
  fen: '8/2P5/1pkp4/1p1p4/8/2K5/8/8 w - - 0 1',
  moves: ['c7c8q'],
  solution: 'c8=Q#',
};

test('Speed scoring awards 10–20 points linearly by remaining time (max 100 per 5-puzzle match)', () => {
  assert.equal(calculatePuzzleScore(0, 15000), 20);
  assert.equal(calculatePuzzleScore(3000, 15000), 18);
  assert.equal(calculatePuzzleScore(7500, 15000), 15);
  assert.equal(calculatePuzzleScore(12000, 15000), 12);
  assert.equal(calculatePuzzleScore(15000, 15000), 10);
  assert.equal(calculatePuzzleScore(-500, 15000), 20);
  assert.equal(calculatePuzzleScore(99000, 15000), 10);
  assert.equal(calculatePuzzleScore(17500, 35000), 15);
});

test('getPuzzleBreakdown has 15000 puzzles and getRandomPuzzles(5) deals 2 M1 + 2 M2 + 1 M3', () => {
  const breakdown = getPuzzleBreakdown();
  assert.equal(breakdown.total, 15000);
  assert.equal(breakdown.mateIn1, 6000);
  assert.equal(breakdown.mateIn2, 6000);
  assert.equal(breakdown.mateIn3, 3000);

  const set = getRandomPuzzles(5);
  assert.equal(set.length, 5);
  assert.equal(new Set(set.map((p) => p.id)).size, 5);
  assert.equal(set.filter((p) => p.mateIn === 1).length, 2);
  assert.equal(set.filter((p) => p.mateIn === 2).length, 2);
  assert.equal(set.filter((p) => p.mateIn === 3).length, 1);
});

test('ELO calculates K=32 win/loss and draw for equal 1200 players', () => {
  const winLoss = calculateMatchElo(1200, 1200, 1);
  assert.deepEqual(winLoss.playerA, { newRating: 1216, delta: 16 });
  assert.deepEqual(winLoss.playerB, { newRating: 1184, delta: -16 });

  const draw = calculateMatchElo(1200, 1200, 0.5);
  assert.deepEqual(draw.playerA, { newRating: 1200, delta: 0 });
  assert.deepEqual(draw.playerB, { newRating: 1200, delta: 0 });

  assert.equal(sanitizeRating(undefined), DEFAULT_RATING);
  assert.equal(sanitizeRating('bad'), DEFAULT_RATING);
  assert.equal(sanitizeRating(50), 100);
  assert.equal(sanitizeRating(9999), 3500);
});

test('Matchmaking randomizes bot fallback delay between 3s and 7s by default', () => {
  const mmLow = new MatchmakingQueue({
    onHumanMatch: () => {},
    onBotMatch: () => {},
    rng: () => 0,
  });
  const mmHigh = new MatchmakingQueue({
    onHumanMatch: () => {},
    onBotMatch: () => {},
    rng: () => 0.999999,
  });
  assert.equal(mmLow.nextBotFallbackMs(), 3000);
  assert.equal(mmHigh.nextBotFallbackMs(), 7000);
});

test('Matchmaking pairs two humans FIFO and ignores duplicate enqueue', () => {
  const matches = [];
  const mm = new MatchmakingQueue({
    botFallbackMs: 5000,
    onHumanMatch: (a, b) => matches.push([a.socketId, b.socketId]),
    onBotMatch: () => {
      throw new Error('should not spawn bot when human matches');
    },
  });

  try {
    assert.deepEqual(mm.enqueue('s1', 1200, 'in'), { status: 'queued' });
    assert.deepEqual(mm.enqueue('s1', 1200, 'us'), { status: 'already_queued' });
    assert.deepEqual(mm.enqueue('s2', 1250, 'gb'), { status: 'matched' });
    assert.deepEqual(matches, [['s1', 's2']]);
    assert.equal(sanitizeCountryCode('fr'), 'FR');
    assert.equal(sanitizeCountryCode('invalid'), null);
    assert.equal(sanitizeCountryCode('12'), null);
  } finally {
    mm.clearAll();
  }
});

test('GameManager handles Mate-in-2 and Mate-in-3 multi-move replies independently per player', async () => {
  let clock = 1000;
  const rec = createRecorder();
  const gm = new GameManager({
    emitToSocket: rec.emitToSocket.bind(rec),
    pickPuzzles: () => [SAMPLE_M2, SAMPLE_M3],
    totalPuzzles: 2,
    intermissionMs: 25,
    finalPauseMs: 25,
    now: () => clock,
  });

  try {
    const room = gm.createHumanRoom(
      { socketId: 'p1', rating: 1200, country: 'IN' },
      { socketId: 'p2', rating: 1200, country: 'DE' },
    );

    const match1 = rec.forSocket('p1', 'match_found')[0].payload;
    const match2 = rec.forSocket('p2', 'match_found')[0].payload;
    assert.equal(match1.opponentCountry, 'DE');
    assert.equal(match2.opponentCountry, 'IN');

    const start1 = rec.forSocket('p1', 'puzzle_start')[0].payload;
    assert.equal(start1.mateIn, 2);
    assert.equal(start1.durationMs, DURATION_BY_MATE_IN[2]);
    assert.equal('moves' in start1, false);
    assert.equal('solution' in start1, false);

    // P1 solves M2: move 1 -> auto reply -> move 2 (checkmate)
    clock += 2500;
    const m2Step1 = gm.submitMove('p1', { roomId: room.id, puzzleIndex: 0, ...parseUci(SAMPLE_M2.moves[0]) });
    assert.equal(m2Step1.outcome, 'continue');
    assert.equal(m2Step1.movesLeft, 1);
    assert.equal(rec.forSocket('p1', 'move_reply').length, 1);
    // Opponent does NOT get P1's move_reply!
    assert.equal(rec.forSocket('p2', 'move_reply').length, 0);

    clock += 2500; // 5s / 25s -> 18 pts
    const m2Step2 = gm.submitMove('p1', { roomId: room.id, puzzleIndex: 0, ...parseUci(SAMPLE_M2.moves[2]) });
    assert.equal(m2Step2.outcome, 'correct');
    assert.equal(m2Step2.points, 18);

    // P2 plays a wrong move on M2 move 1 -> 0 pts
    const p2Wrong = gm.submitMove('p2', { roomId: room.id, puzzleIndex: 0, from: 'a1', to: 'h8' });
    assert.equal(p2Wrong.outcome, 'wrong');
    assert.equal(p2Wrong.points, 0);

    await new Promise((r) => setTimeout(r, 45));

    // Puzzle 2: Mate in 3
    const start2 = rec.forSocket('p1', 'puzzle_start')[1].payload;
    assert.equal(start2.mateIn, 3);
    assert.equal(start2.durationMs, DURATION_BY_MATE_IN[3]);

    // P1 plays all 3 winning moves (moves[0], moves[2], moves[4])
    const s1 = gm.submitMove('p1', { roomId: room.id, puzzleIndex: 1, ...parseUci(SAMPLE_M3.moves[0]) });
    assert.equal(s1.outcome, 'continue');
    assert.equal(s1.movesLeft, 2);

    const s2 = gm.submitMove('p1', { roomId: room.id, puzzleIndex: 1, ...parseUci(SAMPLE_M3.moves[2]) });
    assert.equal(s2.outcome, 'continue');
    assert.equal(s2.movesLeft, 1);

    const s3 = gm.submitMove('p1', { roomId: room.id, puzzleIndex: 1, ...parseUci(SAMPLE_M3.moves[4]) });
    assert.equal(s3.outcome, 'correct');
    assert.equal(s3.points, 20);

    gm.submitMove('p2', { roomId: room.id, puzzleIndex: 1, from: 'a1', to: 'h8' });
    await new Promise((r) => setTimeout(r, 45));

    const p1Over = rec.forSocket('p1', 'round_over')[0].payload;
    assert.equal(p1Over.result, 'win');
    assert.equal(p1Over.myScore, 38);
    assert.equal(p1Over.history.length, 2);
    assert.equal(p1Over.history[0].mateIn, 2);
    assert.equal(p1Over.history[0].fen, SAMPLE_M2.fen);
    assert.equal(p1Over.history[0].firstMoveUci, SAMPLE_M2.moves[0]);
    assert.equal(p1Over.history[0].myFirstWrongMove, null);
    assert.equal(p1Over.history[1].mateIn, 3);
    assert.equal(p1Over.history[1].firstMoveUci, SAMPLE_M3.moves[0]);
    assert.equal(gm.getActiveRoomCount(), 0);
  } finally {
    gm.clearAll();
  }
});

test('GameManager resolves exact tie as draw with 0 Elo delta', async () => {
  let clock = 0;
  const rec = createRecorder();
  const gm = new GameManager({
    emitToSocket: rec.emitToSocket.bind(rec),
    pickPuzzles: () => [BACK_RANK_WHITE],
    totalPuzzles: 1,
    puzzleDurationMs: 15000,
    intermissionMs: 20,
    finalPauseMs: 20,
    now: () => clock,
  });

  try {
    const room = gm.createHumanRoom(
      { socketId: 'p1', rating: 1200, country: 'IN' },
      { socketId: 'p2', rating: 1200, country: 'DE' },
    );

    const match1 = rec.forSocket('p1', 'match_found')[0].payload;
    const match2 = rec.forSocket('p2', 'match_found')[0].payload;
    assert.equal(match1.opponentCountry, 'DE');
    assert.equal(match2.opponentCountry, 'IN');
    clock = 5000;
    gm.submitMove('p1', { roomId: room.id, puzzleIndex: 0, from: 'd1', to: 'd8' });
    gm.submitMove('p2', { roomId: room.id, puzzleIndex: 0, from: 'd1', to: 'd8' });

    await new Promise((r) => setTimeout(r, 45));
    const p1Over = rec.forSocket('p1', 'round_over')[0].payload;
    const p2Over = rec.forSocket('p2', 'round_over')[0].payload;
    assert.equal(p1Over.result, 'draw');
    assert.equal(p2Over.result, 'draw');
    assert.equal(p1Over.delta, 0);
    assert.equal(p2Over.delta, 0);
  } finally {
    gm.clearAll();
  }
});

test('GameManager times out puzzle and awards 0 to non-movers', async () => {
  const rec = createRecorder();
  const gm = new GameManager({
    emitToSocket: rec.emitToSocket.bind(rec),
    pickPuzzles: () => [BACK_RANK_WHITE],
    totalPuzzles: 1,
    puzzleDurationMs: 60,
    intermissionMs: 20,
    finalPauseMs: 20,
  });

  try {
    const room = gm.createHumanRoom(
      { socketId: 'p1', rating: 1200, country: 'IN' },
      { socketId: 'p2', rating: 1200, country: 'DE' },
    );

    const match1 = rec.forSocket('p1', 'match_found')[0].payload;
    const match2 = rec.forSocket('p2', 'match_found')[0].payload;
    assert.equal(match1.opponentCountry, 'DE');
    assert.equal(match2.opponentCountry, 'IN');
    gm.submitMove('p1', { roomId: room.id, puzzleIndex: 0, from: 'd1', to: 'd8' });

    await new Promise((r) => setTimeout(r, 120));
    const p1PuzzleOver = rec.forSocket('p1', 'puzzle_over')[0].payload;
    assert.equal(p1PuzzleOver.myResult.status, 'correct');
    assert.equal(p1PuzzleOver.opponentResult.status, 'timeout');
    assert.equal(p1PuzzleOver.opponentResult.points, 0);
  } finally {
    gm.clearAll();
  }
});

test('GameManager validates promotion mate vs non-mating underpromotion', async () => {
  const rec = createRecorder();
  const gm = new GameManager({
    emitToSocket: rec.emitToSocket.bind(rec),
    pickPuzzles: () => [PROMO_WHITE],
    totalPuzzles: 1,
    puzzleDurationMs: 15000,
    finalPauseMs: 20,
  });

  try {
    const room = gm.createHumanRoom(
      { socketId: 'p1', rating: 1200, country: 'IN' },
      { socketId: 'p2', rating: 1200, country: 'DE' },
    );

    const match1 = rec.forSocket('p1', 'match_found')[0].payload;
    const match2 = rec.forSocket('p2', 'match_found')[0].payload;
    assert.equal(match1.opponentCountry, 'DE');
    assert.equal(match2.opponentCountry, 'IN');
    const ack1 = gm.submitMove('p1', {
      roomId: room.id,
      puzzleIndex: 0,
      from: 'c7',
      to: 'c8',
      promotion: 'r',
    });
    const ack2 = gm.submitMove('p2', {
      roomId: room.id,
      puzzleIndex: 0,
      from: 'c7',
      to: 'c8',
      promotion: 'q',
    });
    assert.equal(ack1.outcome, 'wrong');
    assert.equal(ack1.points, 0);
    const p1Ack = rec.forSocket('p1', 'move_ack')[0].payload;
    assert.equal(p1Ack.solution, PROMO_WHITE.solution);
    assert.equal(p1Ack.firstMoveUci, PROMO_WHITE.moves[0]);
    assert.equal(p1Ack.mateIn, 1);
    assert.equal(ack2.outcome, 'correct');
    assert.ok(ack2.points >= 10 && ack2.points <= 20);
  } finally {
    gm.clearAll();
  }
});

test('GameManager treats mid-round disconnect (even during intermission) as forfeit', () => {
  const rec = createRecorder();
  const gm = new GameManager({
    emitToSocket: rec.emitToSocket.bind(rec),
    pickPuzzles: () => [BACK_RANK_WHITE, PROMO_WHITE],
    totalPuzzles: 2,
    puzzleDurationMs: 15000,
    intermissionMs: 5000,
  });

  try {
    const room = gm.createHumanRoom(
      { socketId: 'p1', rating: 1200, country: 'IN' },
      { socketId: 'p2', rating: 1200, country: 'DE' },
    );

    const match1 = rec.forSocket('p1', 'match_found')[0].payload;
    const match2 = rec.forSocket('p2', 'match_found')[0].payload;
    assert.equal(match1.opponentCountry, 'DE');
    assert.equal(match2.opponentCountry, 'IN');
    gm.submitMove('p1', { roomId: room.id, puzzleIndex: 0, from: 'd1', to: 'd8' });
    gm.submitMove('p2', { roomId: room.id, puzzleIndex: 0, from: 'd1', to: 'd8' });
    assert.equal(room.phase, 'intermission');

    assert.equal(gm.handleDisconnect('p1'), true);
    const p2Over = rec.forSocket('p2', 'round_over')[0].payload;
    assert.equal(p2Over.result, 'win');
    assert.equal(p2Over.reason, 'opponent_disconnected');
    assert.equal(gm.getActiveRoomCount(), 0);
  } finally {
    gm.clearAll();
  }
});

test('GameManager bot completes a full 2-puzzle match automatically', async () => {
  const rec = createRecorder();
  const gm = new GameManager({
    emitToSocket: rec.emitToSocket.bind(rec),
    pickPuzzles: (n) => Array.from({ length: n }, () => BACK_RANK_WHITE),
    totalPuzzles: 2,
    puzzleDurationMs: 250,
    intermissionMs: 20,
    finalPauseMs: 20,
    botMinDelayMs: 20,
    botMaxDelayMs: 30,
    botAccuracy: 1,
  });

  try {
    gm.createBotRoom(
      { socketId: 'human', rating: 1200 },
      { id: 'bot-1', rating: 1200, isBot: true, delayMs: 25, accuracy: 1 },
    );

    await new Promise((r) => setTimeout(r, 700));
    const over = rec.forSocket('human', 'round_over')[0]?.payload;
    assert.ok(over, 'expected match to end automatically');
    assert.equal(over.result, 'loss');
    assert.ok(over.opponentScore >= 20 && over.opponentScore <= 40);
    assert.equal(over.myScore, 0);
    assert.equal(over.history.length, 2);
    assert.equal(gm.getActiveRoomCount(), 0);
  } finally {
    gm.clearAll();
  }
});

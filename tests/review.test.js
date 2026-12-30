import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  classifyMove,
  computeAccuracy,
  computeReviewSummary,
  detectMaterialSacrifice,
  evalToBarPercent,
  expectedPoints,
  expectedPointsFromCp,
  formatEval,
  moveAccuracyPercent,
  negateEval,
} from '../client/src/review/classifyMove.js';
import { detectGameOpening, lookupOpening } from '../client/src/review/openingBook.js';
import { looksLikeGameUrl, parsePgnGame } from '../client/src/review/pgnParser.js';
import { parseExternalGameUrl } from '../server/gameImport.js';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

test('Expected points logistic curve and mate-in-N ordering', () => {
  assert.ok(Math.abs(expectedPointsFromCp(0) - 0.5) < 0.0001);
  assert.ok(expectedPointsFromCp(400) > 0.8 && expectedPointsFromCp(400) < 0.9);
  assert.ok(expectedPointsFromCp(-400) < 0.2 && expectedPointsFromCp(-400) > 0.1);

  const m1 = expectedPoints({ type: 'mate', value: 1 });
  const m5 = expectedPoints({ type: 'mate', value: 5 });
  const cp900 = expectedPoints({ type: 'cp', value: 900 });
  const negCp900 = expectedPoints({ type: 'cp', value: -900 });
  const negM5 = expectedPoints({ type: 'mate', value: -5 });
  const negM1 = expectedPoints({ type: 'mate', value: -1 });

  assert.ok(m1 > m5);
  assert.ok(m5 > cp900);
  assert.ok(negCp900 > negM5);
  assert.ok(negM5 > negM1);
  assert.equal(expectedPoints({ type: 'mate', value: 0, winner: true }), 1.0);
  assert.equal(expectedPoints({ type: 'mate', value: 0, winner: false }), 0.0);

  assert.equal(formatEval({ type: 'cp', value: 150 }), '+1.5');
  assert.equal(formatEval({ type: 'cp', value: -230 }), '-2.3');
  assert.equal(formatEval({ type: 'mate', value: 3 }), 'M3');
  assert.equal(formatEval({ type: 'mate', value: -2 }), '-M2');
  assert.deepEqual(negateEval({ type: 'mate', value: 4 }), { type: 'mate', value: -4 });
  assert.ok(evalToBarPercent({ type: 'mate', value: 1 }) >= 95);
  assert.ok(evalToBarPercent({ type: 'mate', value: -1 }) <= 5);
});

test('Priority 1 & 2: Forced and Book classifications take precedence', () => {
  const forced = classifyMove({
    san: 'Kh1',
    uci: 'g1h1',
    fenBefore: START_FEN,
    bestMoveUci: 'g1h1',
    bestEval: { type: 'cp', value: -500 },
    playedEval: { type: 'cp', value: -500 },
    legalMoveCount: 1,
    isBook: true,
  });
  assert.equal(forced.classification, 'forced');

  const book = classifyMove({
    san: 'Bc4',
    uci: 'f1c4',
    fenBefore: START_FEN,
    bestMoveUci: 'f1b5',
    bestEval: { type: 'cp', value: 35 },
    playedEval: { type: 'cp', value: 10 },
    legalMoveCount: 28,
    bookEntry: { eco: 'C50', name: 'Italian Game' },
  });
  assert.equal(book.classification, 'book');
  assert.match(book.explanation, /Italian Game/);
});

test('Priority 3: Brilliant detects genuine sacrifices and respects winning/losing guards', () => {
  // Greek gift style bishop sacrifice on h7 (h7 is defended only by the king, bishop worth 3 for pawn 1).
  const greekGiftFen = 'r1bq1rk1/ppp2ppp/2n1pn2/3p4/2PP4/3BPN2/PP3PPP/RNBQ1RK1 w - - 0 7';
  const simplePosFen = 'r1bq1rk1/ppp2ppp/2n1pn2/3p4/2PP4/2NBPN2/PP3PPP/R2Q1RK1 w - - 0 7';
  // Classic Greek gift setup with h7 only guarded by Kg8 and Bf1->d3->h7 open diagonal.
  const sacFen = 'r1bq1rk1/pppn1ppp/4p3/3p4/3P4/3BPN2/PPP2PPP/RNBQ1RK1 w - - 0 7';
  const sacCheck = detectMaterialSacrifice(sacFen, 'd3h7');
  assert.equal(sacCheck.isSacrifice, true);
  assert.equal(sacCheck.sacrificedPiece, 'b');

  // Quiet non-sacrifice developing move is NOT flagged.
  const quietCheck = detectMaterialSacrifice(simplePosFen, 'c4d5');
  assert.equal(quietCheck.isSacrifice, false);
  void greekGiftFen;

  // Brilliant triggers when sacrifice is Best/Excellent, epPlayed >= 0.45, and epBest < 0.90.
  const brilliant = classifyMove({
    san: 'Bxh7+',
    uci: 'd3h7',
    fenBefore: sacFen,
    bestMoveUci: 'd3h7',
    bestEval: { type: 'cp', value: 300 }, // ep ~0.75 (< 0.90)
    playedEval: { type: 'cp', value: 295 },
    legalMoveCount: 30,
  });
  assert.equal(brilliant.classification, 'brilliant');
  assert.match(brilliant.explanation, /sacrifice/i);

  // Already completely winning (epBest >= 0.90) -> should NOT be Brilliant.
  const alreadyWinning = classifyMove({
    san: 'Bxh7+',
    uci: 'd3h7',
    fenBefore: sacFen,
    bestMoveUci: 'd3h7',
    bestEval: { type: 'cp', value: 900 }, // ep > 0.96
    playedEval: { type: 'cp', value: 900 },
    legalMoveCount: 30,
  });
  assert.notEqual(alreadyWinning.classification, 'brilliant');

  // Still bad after sacrifice (epPlayed < 0.45) -> should NOT be Brilliant.
  const badSac = classifyMove({
    san: 'Bxh7+',
    uci: 'd3h7',
    fenBefore: sacFen,
    bestMoveUci: 'd3h7',
    bestEval: { type: 'cp', value: -150 }, // ep < 0.45
    playedEval: { type: 'cp', value: -150 },
    legalMoveCount: 30,
  });
  assert.notEqual(badSac.classification, 'brilliant');

  // Elo-scaled leniency: slightly larger loss (0.024) still Brilliant for 1100, not for 2000.
  const lowElo = classifyMove({
    san: 'Bxh7+',
    uci: 'd3h7',
    fenBefore: sacFen,
    bestMoveUci: 'a2a3',
    bestEval: { type: 'cp', value: 200 },
    playedEval: { type: 'cp', value: 170 }, // ~0.024 ep loss
    legalMoveCount: 30,
    playerElo: 1100,
    isSacrificeOverride: true,
  });
  assert.equal(lowElo.classification, 'brilliant');
});

test('Priority 4: Great detects only-good-move gap and critical game saves', () => {
  const onlyMove = classifyMove({
    san: 'Nf6+',
    uci: 'e4f6',
    fenBefore: START_FEN,
    bestMoveUci: 'e4f6',
    bestEval: { type: 'cp', value: 300 }, // ep ~0.75
    secondBestEval: { type: 'cp', value: -50 }, // ep ~0.45 -> gap 0.30 >= 0.15
    playedEval: { type: 'cp', value: 300 },
    legalMoveCount: 25,
  });
  assert.equal(onlyMove.classification, 'great');

  // Mate vs non-mate is also a Great only move!
  const onlyMate = classifyMove({
    san: 'Qh7#',
    uci: 'h5h7',
    fenBefore: START_FEN,
    bestMoveUci: 'h5h7',
    bestEval: { type: 'mate', value: 2 },
    secondBestEval: { type: 'cp', value: 0 },
    playedEval: { type: 'mate', value: 2 },
    legalMoveCount: 20,
  });
  assert.equal(onlyMate.classification, 'great');

  // Critical save turning losing position into equal/better.
  const saveMove = classifyMove({
    san: 'Qd1',
    uci: 'e2d1',
    fenBefore: START_FEN,
    bestMoveUci: 'e2d1',
    bestEval: { type: 'cp', value: 10 },
    secondBestEval: { type: 'cp', value: -20 },
    playedEval: { type: 'cp', value: 10 },
    prevOpponentEvalBefore: { type: 'cp', value: 450 }, // opponent was winning ~0.84
    legalMoveCount: 20,
  });
  assert.equal(saveMove.classification, 'great');
});

test('Priority 5: Miss triggers after opponent Mistake/Blunder when failing to punish', () => {
  const miss = classifyMove({
    san: 'a3',
    uci: 'a2a3',
    fenBefore: START_FEN,
    bestMoveUci: 'd2d4',
    bestMoveSan: 'd4',
    bestEval: { type: 'cp', value: 350 }, // ~0.78
    playedEval: { type: 'cp', value: 20 }, // ~0.52 -> lost ~0.26 >= 0.15
    prevOpponentClassification: 'blunder',
    legalMoveCount: 20,
  });
  assert.equal(miss.classification, 'miss');
  assert.match(miss.explanation, /d4/);

  // Same loss NOT following opponent error is a Blunder, not a Miss.
  const blunder = classifyMove({
    san: 'a3',
    uci: 'a2a3',
    fenBefore: START_FEN,
    bestMoveUci: 'd2d4',
    bestMoveSan: 'd4',
    bestEval: { type: 'cp', value: 350 },
    playedEval: { type: 'cp', value: 20 },
    prevOpponentClassification: 'good',
    legalMoveCount: 20,
  });
  assert.equal(blunder.classification, 'blunder');
});

test('Priority 6: Standard expected points buckets (Best, Excellent, Good, Inaccuracy, Mistake, Blunder)', () => {
  const bucketForCpAfter = (cpBefore, cpAfter, isBest = false) =>
    classifyMove({
      san: 'e4',
      uci: isBest ? 'e2e4' : 'a2a3',
      fenBefore: START_FEN,
      bestMoveUci: 'e2e4',
      bestEval: { type: 'cp', value: cpBefore },
      playedEval: { type: 'cp', value: cpAfter },
      legalMoveCount: 20,
    }).classification;

  assert.equal(bucketForCpAfter(0, 0, true), 'best');
  assert.equal(bucketForCpAfter(0, -15), 'excellent'); // ~0.014 loss
  assert.equal(bucketForCpAfter(0, -35), 'good'); // ~0.032 loss
  assert.equal(bucketForCpAfter(0, -80), 'inaccuracy'); // ~0.073 loss
  assert.equal(bucketForCpAfter(0, -160), 'mistake'); // ~0.145 loss
  assert.equal(bucketForCpAfter(0, -320), 'blunder'); // ~0.266 loss
});

test('Accuracy uses exponential CAPS2/Lichess curve, penalizes blunders, and excludes Book/Forced', () => {
  assert.equal(moveAccuracyPercent(0), 100);
  assert.ok(moveAccuracyPercent(0.05) < 85 && moveAccuracyPercent(0.05) > 75);
  assert.ok(moveAccuracyPercent(0.15) < 55 && moveAccuracyPercent(0.15) > 45);
  assert.ok(moveAccuracyPercent(0.30) < 30 && moveAccuracyPercent(0.30) > 20);

  // All best moves -> exactly 100%.
  assert.equal(
    computeAccuracy(
      [
        { color: 'w', classification: 'book', expectedPointsLost: 0.4 },
        { color: 'w', classification: 'forced', expectedPointsLost: 0.5 },
        { color: 'w', classification: 'best', expectedPointsLost: 0 },
        { color: 'w', classification: 'best', expectedPointsLost: 0 },
      ],
      'w',
    ),
    100,
  );

  // Blunders drag accuracy sharply down instead of staying inflated at 90%+.
  const moves = [
    { color: 'w', classification: 'book', expectedPointsLost: 0.4 },
    { color: 'w', classification: 'forced', expectedPointsLost: 0.5 },
    { color: 'w', classification: 'best', expectedPointsLost: 0 },
    { color: 'w', classification: 'mistake', expectedPointsLost: 0.15 },
    { color: 'b', classification: 'blunder', expectedPointsLost: 0.25 },
  ];
  const whiteAcc = computeAccuracy(moves, 'w');
  const blackAcc = computeAccuracy(moves, 'b');
  assert.ok(whiteAcc > 65 && whiteAcc < 78, `expected realistic white accuracy, got ${whiteAcc}`);
  assert.ok(blackAcc > 25 && blackAcc < 38, `expected harsh blunder accuracy, got ${blackAcc}`);

  const summary = computeReviewSummary(moves);
  assert.equal(summary.white.counts.book, 1);
  assert.equal(summary.white.counts.forced, 1);
  assert.equal(summary.white.counts.best, 1);
  assert.equal(summary.white.counts.mistake, 1);
  assert.equal(summary.black.counts.blunder, 1);
});

test('PGN parser preserves ratings, metadata, FENs, and rejects malformed inputs', () => {
  const pgn = `[Event "Rated Blitz"]
[White "Alice"]
[Black "Bob"]
[WhiteElo "1620"]
[BlackElo "1595"]
[Result "1-0"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 1-0`;

  const parsed = parsePgnGame(pgn);
  assert.equal(parsed.headers.white, 'Alice');
  assert.equal(parsed.headers.black, 'Bob');
  assert.equal(parsed.headers.whiteElo, 1620);
  assert.equal(parsed.headers.blackElo, 1595);
  assert.equal(parsed.plies.length, 6);
  assert.equal(parsed.plies[0].san, 'e4');
  assert.equal(parsed.plies[0].uci, 'e2e4');
  assert.equal(parsed.plies[0].legalMoveCount, 20);
  assert.equal(parsed.plies[4].fenAfter, parsed.plies[5].fenBefore);

  const opening = detectGameOpening(parsed.plies);
  assert.equal(opening?.name, 'Giuoco Piano');
  assert.ok(lookupOpening({ ply: 1, sanPrefix: 'e4' }));
  assert.equal(lookupOpening({ ply: 20, sanPrefix: 'e4' }), null);

  assert.throws(() => parsePgnGame(''), /Paste a PGN/);
  assert.throws(() => parsePgnGame('1. e4 e5 2. NotAMove'), /Could not parse/);
});

test('External game URL detection supports Lichess and Chess.com only', () => {
  assert.equal(looksLikeGameUrl('https://lichess.org/AbCdEfGh'), true);
  assert.equal(looksLikeGameUrl('https://www.chess.com/game/live/123456789'), true);
  assert.equal(looksLikeGameUrl('1. e4 e5 2. Nf3 Nc6'), false);

  assert.deepEqual(parseExternalGameUrl('https://lichess.org/AbCdEfGh/black'), {
    source: 'lichess',
    gameId: 'AbCdEfGh',
  });
  assert.deepEqual(parseExternalGameUrl('https://www.chess.com/game/live/9876543210'), {
    source: 'chesscom',
    gameType: 'live',
    gameId: '9876543210',
  });
  assert.equal(parseExternalGameUrl('https://evil.example.com/game/12345678'), null);
});

import { Chess } from 'chess.js';

export const PIECE_VALUES = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

export const PIECE_NAMES = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

export const CLASSIFICATIONS = [
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'book',
  'forced',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
];

export const CLASSIFICATION_META = {
  brilliant: { label: 'Brilliant', symbol: '!!', short: '!!' },
  great: { label: 'Great', symbol: '!', short: '!' },
  best: { label: 'Best', symbol: '*', short: 'Best' },
  excellent: { label: 'Excellent', symbol: '+', short: 'Exc' },
  good: { label: 'Good', symbol: '', short: 'Good' },
  book: { label: 'Book', symbol: 'B', short: 'Book' },
  forced: { label: 'Forced', symbol: 'F', short: 'Frc' },
  inaccuracy: { label: 'Inaccuracy', symbol: '?!', short: '?!' },
  mistake: { label: 'Mistake', symbol: '?', short: '?' },
  miss: { label: 'Miss', symbol: 'X', short: 'Miss' },
  blunder: { label: 'Blunder', symbol: '??', short: '??' },
};

/**
 * Converts a centipawn evaluation (from the moving player's perspective)
 * into Expected Points [0.0, 1.0] using the Lichess/Chess.com sigmoid curve.
 */
export function expectedPointsFromCp(cp) {
  if (!Number.isFinite(cp)) return 0.5;
  const clamped = Math.max(-10000, Math.min(10000, cp));
  return 0.5 + 0.5 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
}

/**
 * Converts a structured engine eval ({ type: 'cp' | 'mate', value })
 * from the moving player's perspective into Expected Points [0.0, 1.0].
 * Mate-in-N scores map close to 1.0 (positive) or 0.0 (negative), preserving
 * distance ordering so M1 > M5 and -M5 > -M1.
 */
export function expectedPoints(evalScore) {
  if (!evalScore || typeof evalScore !== 'object') return 0.5;
  if (evalScore.type === 'mate') {
    const n = evalScore.value;
    if (n === 0) return evalScore.winner === false ? 0.0 : 1.0;
    if (n > 0) {
      return Math.min(0.999, 0.99 + 0.009 / Math.max(1, n));
    }
    return Math.max(0.001, 0.01 - 0.009 / Math.max(1, Math.abs(n)));
  }
  return expectedPointsFromCp(evalScore.value);
}

/**
 * Negates an engine eval object when switching perspectives (White <-> Black).
 */
export function negateEval(evalScore) {
  if (!evalScore || typeof evalScore !== 'object') return null;
  if (evalScore.type === 'mate') {
    if (evalScore.value === 0) {
      return { type: 'mate', value: 0, winner: evalScore.winner === false };
    }
    return { type: 'mate', value: -evalScore.value };
  }
  return { type: 'cp', value: evalScore.value === 0 ? 0 : -evalScore.value };
}

/**
 * Converts a White-perspective evaluation to a display string (e.g. "+1.25", "-0.40", "M3").
 */
export function formatEval(evalScore) {
  if (!evalScore || typeof evalScore !== 'object') return '0.0';
  if (evalScore.type === 'mate') {
    if (evalScore.value === 0) return evalScore.winner === false ? '-M0' : 'M0';
    return evalScore.value > 0 ? `M${evalScore.value}` : `-M${Math.abs(evalScore.value)}`;
  }
  const pawns = evalScore.value / 100;
  if (Math.abs(pawns) < 0.005) return '0.0';
  return pawns > 0 ? `+${pawns.toFixed(1)}` : pawns.toFixed(1);
}

/**
 * Maps a White-perspective eval to an evaluation bar percentage [4, 96].
 */
export function evalToBarPercent(evalScore) {
  const ep = expectedPoints(evalScore);
  return Math.max(4, Math.min(96, ep * 100));
}

function uciToMoveObj(uci) {
  if (typeof uci !== 'string' || uci.length < 4) return null;
  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  const promotion = uci.length >= 5 ? uci[4].toLowerCase() : undefined;
  return promotion ? { from, to, promotion } : { from, to };
}

export function uciToSan(fen, uci) {
  if (!fen || !uci) return uci || '';
  const moveObj = uciToMoveObj(uci);
  if (!moveObj) return uci;
  try {
    const chess = new Chess(fen);
    const applied = chess.move(moveObj);
    return applied ? applied.san : uci;
  } catch {
    return uci;
  }
}

/**
 * Detects whether a move involves a genuine material sacrifice:
 * 1) Moving a non-pawn piece (N/B/R/Q) onto a square where the opponent can
 *    capture it for a net material gain of >= 2 (either undefended or defended
 *    only by higher-value pieces while captured by a strictly lower piece).
 * 2) Leaving another friendly non-pawn piece hanging/capturable by the opponent
 *    for a net material gain of >= 3 on the very next turn (e.g. counter-sacrifice).
 *
 * Returns { isSacrifice: boolean, sacrificedPiece: string | null }.
 */
export function detectMaterialSacrifice(fenBefore, moveUci) {
  const moveObj = uciToMoveObj(moveUci);
  if (!fenBefore || !moveObj) {
    return { isSacrifice: false, sacrificedPiece: null };
  }

  let chess;
  try {
    chess = new Chess(fenBefore);
  } catch {
    return { isSacrifice: false, sacrificedPiece: null };
  }

  const beforeMoves = chess.moves({ verbose: true });
  const played = beforeMoves.find(
    (m) =>
      m.from === moveObj.from &&
      m.to === moveObj.to &&
      (m.promotion || '') === (moveObj.promotion || ''),
  );

  if (!played) {
    return { isSacrifice: false, sacrificedPiece: null };
  }

  const applied = chess.move({
    from: played.from,
    to: played.to,
    promotion: played.promotion || undefined,
  });
  if (!applied || chess.isCheckmate() || chess.isStalemate()) {
    return { isSacrifice: false, sacrificedPiece: null };
  }

  const capturedValue = applied.captured ? PIECE_VALUES[applied.captured] || 0 : 0;
  const movedValue = PIECE_VALUES[applied.piece] || 0;
  const movedTo = applied.to;
  const moverColor = applied.color;
  const opponentMoves = chess.moves({ verbose: true });

  // Helper: check if the mover can recapture a square after opponent takes there.
  const canRecaptureAt = (afterOppFen, square) => {
    try {
      const test = new Chess(afterOppFen);
      const replies = test.moves({ verbose: true });
      let cheapest = Infinity;
      for (const r of replies) {
        if (r.to === square && r.color === moverColor) {
          const val = PIECE_VALUES[r.piece] || 0;
          if (val < cheapest) cheapest = val;
        }
      }
      return cheapest;
    } catch {
      return Infinity;
    }
  };

  // Case 1: The moved non-pawn piece itself can be captured at a net loss.
  if (movedValue >= 3) {
    const capturesOnMoved = opponentMoves.filter((m) => m.to === movedTo && m.captured);
    for (const cap of capturesOnMoved) {
      const oppAttackerVal = PIECE_VALUES[cap.piece] || 0;
      const testAfterOpp = new Chess(chess.fen());
      const oppApplied = testAfterOpp.move({
        from: cap.from,
        to: cap.to,
        promotion: cap.promotion || undefined,
      });
      if (!oppApplied) continue;

      const cheapestRecapture = canRecaptureAt(testAfterOpp.fen(), movedTo);
      const undefended = cheapestRecapture === Infinity;
      const lowerTakesHigher = oppAttackerVal < movedValue;

      if (undefended && movedValue - capturedValue >= 2) {
        return { isSacrifice: true, sacrificedPiece: applied.piece };
      }
      if (lowerTakesHigher && movedValue - oppAttackerVal - capturedValue >= 1) {
        return { isSacrifice: true, sacrificedPiece: applied.piece };
      }
      if (!undefended && movedValue - oppAttackerVal >= 2 && capturedValue <= oppAttackerVal) {
        return { isSacrifice: true, sacrificedPiece: applied.piece };
      }
    }
  }

  // Case 2: Ignored / hanging non-pawn piece elsewhere on the board (e.g. bishop sac left en prise).
  let prevAttackerGain = 0;
  try {
    const prevBoard = new Chess(fenBefore);
    // Estimate whether the opponent already had an identical capture before this move.
    const fenParts = fenBefore.split(' ');
    fenParts[1] = chess.turn();
    fenParts[3] = '-';
    const flipped = new Chess(fenParts.join(' '));
    const oppPrevCaps = flipped.moves({ verbose: true }).filter((m) => m.captured);
    for (const cap of oppPrevCaps) {
      const gain = (PIECE_VALUES[cap.captured] || 0) - (PIECE_VALUES[cap.piece] || 0);
      if (gain > prevAttackerGain) prevAttackerGain = gain;
    }
    void prevBoard;
  } catch {
    // Ignore when flipping turn yields an illegal position (e.g., king in check).
  }

  const otherCaptures = opponentMoves.filter((m) => m.captured && m.to !== movedTo);
  for (const cap of otherCaptures) {
    const targetVal = PIECE_VALUES[cap.captured] || 0;
    const oppVal = PIECE_VALUES[cap.piece] || 0;
    if (targetVal < 3) continue;

    const testAfterOpp = new Chess(chess.fen());
    const oppApplied = testAfterOpp.move({
      from: cap.from,
      to: cap.to,
      promotion: cap.promotion || undefined,
    });
    if (!oppApplied) continue;

    const cheapestRecapture = canRecaptureAt(testAfterOpp.fen(), cap.to);
    const undefended = cheapestRecapture === Infinity;
    const netOppGain = undefended ? targetVal : targetVal - oppVal;

    // Require that this is at least a piece sacrifice net of what we just captured,
    // and didn't merely leave an equally losing blunder already hanging.
    if (netOppGain >= 3 && netOppGain - capturedValue >= 2 && (undefended || oppVal < targetVal)) {
      if (prevAttackerGain < 3 || capturedValue > 0 || played.piece !== cap.captured) {
        return { isSacrifice: true, sacrificedPiece: cap.captured };
      }
    }
  }

  return { isSacrifice: false, sacrificedPiece: null };
}

function getBrilliantLeniency(playerElo) {
  if (!Number.isFinite(playerElo)) return 0.02;
  if (playerElo < 1200) return 0.03;
  if (playerElo < 1600) return 0.025;
  return 0.02;
}

function buildExplanation({
  classification,
  san,
  bestMoveSan,
  bookEntry,
  sacrificedPiece,
  evalBefore,
  evalAfter,
  bestEval,
  isGreatOnlyMove,
}) {
  const altBestSan = bestMoveSan && bestMoveSan !== san ? bestMoveSan : '';
  switch (classification) {
    case 'forced':
      return 'Only legal move in the position.';
    case 'book':
      return bookEntry?.name
        ? `Opening theory: ${bookEntry.name}${bookEntry.eco ? ` (${bookEntry.eco})` : ''}.`
        : 'Standard opening book move.';
    case 'brilliant': {
      const pieceName = sacrificedPiece ? PIECE_NAMES[sacrificedPiece] : 'piece';
      return `Brilliant ${pieceName} sacrifice! ${san} keeps a strong position.`;
    }
    case 'great':
      if (isGreatOnlyMove) {
        return `${san} was the only good move in this position.`;
      }
      return `${san} turns the position around with precision.`;
    case 'miss':
      return altBestSan
        ? `Missed a strong punishment after the opponent's error. Best move was ${altBestSan}.`
        : 'Missed a decisive opportunity after the opponent erred.';
    case 'best':
      if (evalAfter?.type === 'mate' && evalAfter.value >= 0) {
        return evalAfter.value === 0
          ? `${san} delivers checkmate.`
          : `${san} finds a forced mate in ${evalAfter.value}.`;
      }
      return `${san} is the top engine move.`;
    case 'excellent':
      return `${san} is nearly as strong as ${altBestSan || 'the best move'}.`;
    case 'good':
      return `${san} is a solid move, though ${altBestSan || 'another move'} was slightly stronger.`;
    case 'inaccuracy':
      return altBestSan
        ? `Slight slip. Best move was ${altBestSan}.`
        : 'Slight inaccuracy that lets some edge go.';
    case 'mistake':
      if (bestEval?.type === 'mate' && bestEval.value > 0) {
        return `Mistake. ${altBestSan || 'Another move'} kept a forced mate.`;
      }
      return altBestSan
        ? `Mistake. Best move was ${altBestSan}.`
        : 'Mistake that significantly drops your position.';
    case 'blunder':
      if (evalAfter?.type === 'mate' && evalAfter.value < 0) {
        return `Blunder! Allows mate in ${Math.abs(evalAfter.value)}. Better was ${altBestSan || 'defending'}.`;
      }
      if (evalBefore?.type === 'mate' && evalBefore.value > 0) {
        return `Blunder! Throws away a forced mate. Best move was ${altBestSan || 'the mate line'}.`;
      }
      return altBestSan
        ? `Blunder! Best move was ${altBestSan}.`
        : 'Blunder that gives away a major advantage.';
    default:
      return `${san} played.`;
  }
}

/**
 * Classifies a single chess move following Chess.com's expected-points rules.
 *
 * All evaluations passed in MUST be from the moving player's perspective:
 * - bestEval: { type: 'cp' | 'mate', value } for the top engine move before this ply
 * - secondBestEval: { type: 'cp' | 'mate', value } | null for MultiPV #2 before this ply
 * - playedEval: { type: 'cp' | 'mate', value } for the position AFTER the played move
 *   (flipped to the moving player's perspective)
 */
export function classifyMove({
  san,
  uci,
  fenBefore,
  bestMoveUci = null,
  bestMoveSan = null,
  bestEval = null,
  secondBestEval = null,
  playedEval = null,
  legalMoveCount = 20,
  isBook = false,
  bookEntry = null,
  prevOpponentClassification = null,
  prevOpponentEvalBefore = null, // opponent's eval before their move (optional)
  playerElo = null,
  isSacrificeOverride = null,
}) {
  const isForced = legalMoveCount === 1;
  const normalizedPlayedUci = (uci || '').toLowerCase();
  const normalizedBestUci = (bestMoveUci || '').toLowerCase();
  const isBestMove =
    Boolean(normalizedBestUci) &&
    Boolean(normalizedPlayedUci) &&
    normalizedPlayedUci === normalizedBestUci;

  const epBest = expectedPoints(bestEval);
  const epSecondBest = secondBestEval ? expectedPoints(secondBestEval) : null;
  const rawEpPlayed = playedEval ? expectedPoints(playedEval) : epBest;
  // Don't let shallow horizon mismatch mask a forced mate against the player.
  const playedAllowsForcedMate =
    playedEval?.type === 'mate' && playedEval.value < 0 && !(bestEval?.type === 'mate' && bestEval.value < 0);
  const effectiveIsBest = isBestMove && !playedAllowsForcedMate;
  const epPlayed = effectiveIsBest ? epBest : rawEpPlayed;
  const expectedPointsLost = effectiveIsBest ? 0 : Math.max(0, epBest - epPlayed);

  const resolvedBestSan =
    bestMoveSan || (fenBefore && bestMoveUci ? uciToSan(fenBefore, bestMoveUci) : '');

  let classification = 'good';
  let isGreatOnlyMove = false;
  let sacrificedPiece = null;

  // Priority 1: Forced
  if (isForced) {
    classification = 'forced';
  }
  // Priority 2: Book
  else if (isBook || bookEntry) {
    classification = 'book';
  } else {
    const brilliantMaxLoss = getBrilliantLeniency(playerElo);

    // Priority 3: Brilliant (!!)
    let sacrificeResult = { isSacrifice: false, sacrificedPiece: null };
    if (
      expectedPointsLost <= brilliantMaxLoss &&
      epPlayed >= 0.45 &&
      epBest < 0.9
    ) {
      if (isSacrificeOverride !== null) {
        sacrificeResult = {
          isSacrifice: Boolean(isSacrificeOverride),
          sacrificedPiece: isSacrificeOverride ? 'n' : null,
        };
      } else {
        sacrificeResult = detectMaterialSacrifice(fenBefore, uci);
      }
    }

    if (
      sacrificeResult.isSacrifice &&
      expectedPointsLost <= brilliantMaxLoss &&
      epPlayed >= 0.45 &&
      epBest < 0.9
    ) {
      classification = 'brilliant';
      sacrificedPiece = sacrificeResult.sacrificedPiece;
    }
    // Priority 4: Great (!)
    else {
      const gapToSecond = epSecondBest !== null ? epBest - epSecondBest : 0;
      const onlyGoodMove = epSecondBest !== null && gapToSecond >= 0.15;
      const criticalSaveOrSwing =
        (prevOpponentEvalBefore !== null &&
          expectedPoints(prevOpponentEvalBefore) >= 0.7 &&
          epPlayed >= 0.45) ||
        (epSecondBest !== null && epBest >= 0.65 && epSecondBest <= 0.5);

      if ((effectiveIsBest || expectedPointsLost <= 0.01) && (onlyGoodMove || criticalSaveOrSwing)) {
        classification = 'great';
        isGreatOnlyMove = onlyGoodMove;
      }
      // Priority 5: Miss
      else if (
        (prevOpponentClassification === 'mistake' || prevOpponentClassification === 'blunder') &&
        expectedPointsLost >= 0.15
      ) {
        classification = 'miss';
      }
      // Priority 6: Standard expected points buckets
      else if (effectiveIsBest || expectedPointsLost <= 0.0001) {
        classification = 'best';
      } else if (expectedPointsLost <= 0.02) {
        classification = 'excellent';
      } else if (expectedPointsLost <= 0.05) {
        classification = 'good';
      } else if (expectedPointsLost <= 0.1) {
        classification = 'inaccuracy';
      } else if (expectedPointsLost <= 0.2) {
        classification = 'mistake';
      } else {
        classification = 'blunder';
      }
    }
  }

  const explanation = buildExplanation({
    classification,
    san,
    bestMoveSan: resolvedBestSan,
    bookEntry,
    sacrificedPiece,
    evalBefore: bestEval,
    evalAfter: effectiveIsBest ? bestEval : playedEval,
    bestEval,
    isGreatOnlyMove,
  });

  return {
    classification,
    expectedPointsBefore: Number(epBest.toFixed(4)),
    expectedPointsAfter: Number(epPlayed.toFixed(4)),
    expectedPointsLost: Number(expectedPointsLost.toFixed(4)),
    bestMove: resolvedBestSan || bestMoveUci || null,
    bestMoveUci: bestMoveUci || null,
    explanation,
  };
}

function emptyCounts() {
  return {
    brilliant: 0,
    great: 0,
    best: 0,
    excellent: 0,
    good: 0,
    book: 0,
    forced: 0,
    inaccuracy: 0,
    mistake: 0,
    miss: 0,
    blunder: 0,
  };
}

/**
 * Converts a single move's expected points loss [0.0, 1.0] into a Chess.com/Lichess
 * style accuracy score [0.0, 100.0] using the exponential win%-loss curve.
 * Best moves (0 loss) score 100%; blunders drop steeply instead of staying near 90%.
 */
export function moveAccuracyPercent(expectedPointsLost) {
  const winLossPct = Math.max(0, Math.min(100, (expectedPointsLost || 0) * 100));
  if (winLossPct <= 0.0001) return 100;
  const raw = 103.1668 * Math.exp(-0.04354 * winLossPct) - 3.1669;
  return Math.max(0, Math.min(100, raw));
}

function stdDev(values) {
  if (values.length <= 1) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

/**
 * Computes overall Accuracy % for a side following the CAPS2/Lichess approach:
 * exponential per-move accuracy combined via the average of the volatility-weighted
 * mean and harmonic mean across non-book, non-forced analyzed moves.
 */
export function computeAccuracy(moves, color) {
  const scored = moves.filter(
    (m) =>
      m.color === color &&
      m.classification &&
      m.classification !== 'book' &&
      m.classification !== 'forced',
  );
  if (scored.length === 0) return 100;

  const accuracies = scored.map((m) => moveAccuracyPercent(m.expectedPointsLost || 0));

  // Sliding-window win% volatility weights across the full game timeline.
  const winSeries = moves
    .filter((m) => typeof m.expectedPointsWhite === 'number')
    .map((m) => m.expectedPointsWhite * 100);
  const windowSize = Math.min(Math.max(Math.floor(winSeries.length / 10), 2), 8);

  const weights = scored.map((m) => {
    if (winSeries.length < 2 || typeof m.ply !== 'number') return 1;
    const center = Math.max(0, Math.min(winSeries.length - 1, m.ply - 1));
    const start = Math.max(0, center - Math.floor(windowSize / 2));
    const end = Math.min(winSeries.length, start + windowSize);
    const vol = stdDev(winSeries.slice(start, end));
    return Math.max(0.5, Math.min(12, vol));
  });

  let weightedSum = 0;
  let weightTotal = 0;
  let reciprocalSum = 0;

  for (let i = 0; i < accuracies.length; i += 1) {
    const acc = accuracies[i];
    const w = weights[i];
    weightedSum += acc * w;
    weightTotal += w;
    reciprocalSum += 1 / Math.max(acc, 1);
  }

  const weightedMean = weightTotal > 0 ? weightedSum / weightTotal : 0;
  const harmonicMean = accuracies.length / reciprocalSum;
  const combined = (weightedMean + harmonicMean) / 2;

  return Math.round(Math.max(0, Math.min(100, combined)) * 10) / 10;
}

export function computeReviewSummary(moves) {
  const whiteCounts = emptyCounts();
  const blackCounts = emptyCounts();
  for (const m of moves) {
    const bucket = m.color === 'b' ? blackCounts : whiteCounts;
    if (bucket[m.classification] !== undefined) {
      bucket[m.classification] += 1;
    }
  }
  return {
    white: {
      accuracy: computeAccuracy(moves, 'w'),
      counts: whiteCounts,
    },
    black: {
      accuracy: computeAccuracy(moves, 'b'),
      counts: blackCounts,
    },
  };
}

import fs from 'node:fs';

const puzzlesUrl = new URL('./puzzles.json', import.meta.url);
const puzzles = JSON.parse(fs.readFileSync(puzzlesUrl, 'utf8'));

if (!Array.isArray(puzzles) || puzzles.length === 0) {
  throw new Error('puzzles.json must contain a non-empty array of puzzles');
}

const byMateIn = { 1: [], 2: [], 3: [] };
for (const p of puzzles) {
  const tier = p.mateIn || 1;
  if (byMateIn[tier]) byMateIn[tier].push(p);
}

function pickFromPool(pool, count, rng) {
  if (pool.length === 0 || count <= 0) return [];
  const chosen = [];
  const used = new Set();
  const limit = Math.min(count, pool.length);
  while (chosen.length < limit) {
    const idx = Math.floor(rng() * pool.length);
    if (used.has(idx)) continue;
    used.add(idx);
    chosen.push(pool[idx]);
  }
  return chosen;
}

function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function clonePuzzle(puzzle) {
  return {
    id: puzzle.id,
    mateIn: puzzle.mateIn || 1,
    fen: puzzle.fen,
    moves: Array.isArray(puzzle.moves) ? [...puzzle.moves] : [],
    solution: puzzle.solution,
  };
}

/**
 * Returns `count` distinct puzzles. For the default 5-puzzle match, deals a
 * balanced mix (2 Mate-in-1, 2 Mate-in-2, 1 Mate-in-3) in random order.
 */
export function getRandomPuzzles(count = 5, rng = Math.random) {
  if (
    count === 5 &&
    byMateIn[1].length >= 2 &&
    byMateIn[2].length >= 2 &&
    byMateIn[3].length >= 1
  ) {
    const mix = [
      ...pickFromPool(byMateIn[1], 2, rng),
      ...pickFromPool(byMateIn[2], 2, rng),
      ...pickFromPool(byMateIn[3], 1, rng),
    ];
    return shuffle(mix, rng).map(clonePuzzle);
  }

  return pickFromPool(puzzles, count, rng).map(clonePuzzle);
}

export function getRandomPuzzle(rng = Math.random) {
  return getRandomPuzzles(1, rng)[0];
}

export function getPuzzleCount() {
  return puzzles.length;
}

export function getPuzzleBreakdown() {
  return {
    total: puzzles.length,
    mateIn1: byMateIn[1].length,
    mateIn2: byMateIn[2].length,
    mateIn3: byMateIn[3].length,
  };
}

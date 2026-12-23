import fs from 'node:fs';
import { Chess } from 'chess.js';

const puzzlesUrl = new URL('../server/puzzles.json', import.meta.url);
const puzzles = JSON.parse(fs.readFileSync(puzzlesUrl, 'utf8'));

function parseUci(uci) {
  if (typeof uci !== 'string' || uci.length < 4) return null;
  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  const promotion = uci.length >= 5 ? uci[4] : undefined;
  return promotion ? { from, to, promotion } : { from, to };
}

const seenFens = new Set();
const seenIds = new Set();
const counts = { 1: 0, 2: 0, 3: 0, w: 0, b: 0 };
let errors = 0;

for (let i = 0; i < puzzles.length; i += 1) {
  const p = puzzles[i];
  const label = `puzzle[${i}] (id=${p?.id})`;

  if (!p || (typeof p.id !== 'string' && typeof p.id !== 'number')) {
    console.error(`FAIL ${label}: missing valid id`);
    errors += 1;
    continue;
  }
  if (seenIds.has(p.id)) {
    console.error(`FAIL ${label}: duplicate id`);
    errors += 1;
  }
  seenIds.add(p.id);

  if (![1, 2, 3].includes(p.mateIn)) {
    console.error(`FAIL ${label}: invalid mateIn (${p.mateIn})`);
    errors += 1;
    continue;
  }

  if (typeof p.fen !== 'string' || typeof p.solution !== 'string' || !Array.isArray(p.moves)) {
    console.error(`FAIL ${label}: missing fen, moves, or solution`);
    errors += 1;
    continue;
  }

  const expectedLen = p.mateIn * 2 - 1;
  if (p.moves.length !== expectedLen) {
    console.error(`FAIL ${label}: expected ${expectedLen} moves for M${p.mateIn}, got ${p.moves.length}`);
    errors += 1;
    continue;
  }

  const normalizedFen = p.fen.split(' ').slice(0, 4).join(' ');
  if (seenFens.has(normalizedFen)) {
    console.error(`FAIL ${label}: duplicate FEN position`);
    errors += 1;
    continue;
  }
  seenFens.add(normalizedFen);

  let chess;
  try {
    chess = new Chess(p.fen);
  } catch (err) {
    console.error(`FAIL ${label}: invalid FEN (${err.message})`);
    errors += 1;
    continue;
  }

  if (chess.isGameOver()) {
    console.error(`FAIL ${label}: position is already game over`);
    errors += 1;
    continue;
  }

  const turn = chess.turn();
  const opponent = turn === 'w' ? 'b' : 'w';
  const opponentKingSquare = chess
    .board()
    .flat()
    .find((sq) => sq && sq.type === 'k' && sq.color === opponent)?.square;
  if (!opponentKingSquare || chess.isAttacked(opponentKingSquare, turn)) {
    console.error(`FAIL ${label}: opponent king missing or already in check`);
    errors += 1;
    continue;
  }

  let ok = true;
  for (let mIdx = 0; mIdx < p.moves.length; mIdx += 1) {
    const moveObj = parseUci(p.moves[mIdx]);
    if (!moveObj) {
      ok = false;
      break;
    }
    try {
      const applied = chess.move(moveObj);
      if (!applied) {
        ok = false;
        break;
      }
      if (mIdx < p.moves.length - 1 && chess.isCheckmate()) {
        console.error(`FAIL ${label}: premature checkmate at move ${mIdx}`);
        ok = false;
        break;
      }
    } catch {
      ok = false;
      break;
    }
  }

  if (!ok || !chess.isCheckmate()) {
    console.error(`FAIL ${label}: move line does not end in checkmate`);
    errors += 1;
    continue;
  }

  counts[p.mateIn] += 1;
  counts[turn] += 1;
}

console.log(
  `Checked ${puzzles.length} puzzles (M1=${counts[1]}, M2=${counts[2]}, M3=${counts[3]} | W=${counts.w}, B=${counts.b}). Errors: ${errors}`,
);
if (errors > 0) {
  process.exit(1);
}

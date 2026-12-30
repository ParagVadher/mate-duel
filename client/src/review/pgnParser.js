import { Chess } from 'chess.js';

const URL_LIKE_RE = /^https?:\/\//i;
const BARE_SITE_URL_RE = /^(?:www\.)?(?:lichess\.org|chess\.com)\//i;

export function looksLikeGameUrl(input) {
  if (typeof input !== 'string') return false;
  const trimmed = input.trim();
  if (!trimmed || trimmed.includes('\n')) return false;
  return URL_LIKE_RE.test(trimmed) || BARE_SITE_URL_RE.test(trimmed);
}

export function normalizeGameUrl(input) {
  const trimmed = String(input || '').trim();
  if (BARE_SITE_URL_RE.test(trimmed)) return `https://${trimmed}`;
  return trimmed;
}

function parseElo(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  const n = Number(String(raw).trim());
  if (!Number.isFinite(n) || n < 100 || n > 4000) return null;
  return Math.round(n);
}

function cleanPgnForChessJs(rawPgn) {
  return rawPgn
    .replace(/\r\n?/g, '\n')
    .replace(/^\uFEFF/, '')
    .trim();
}

/**
 * Parses a raw PGN string into headers, metadata, initial FEN, and every
 * individual ply with before/after FEN and legal move counts.
 */
export function parsePgnGame(rawInput) {
  if (typeof rawInput !== 'string' || !rawInput.trim()) {
    throw new Error('Paste a PGN or a Lichess / Chess.com game URL to start reviewing.');
  }

  const pgn = cleanPgnForChessJs(rawInput);

  if (looksLikeGameUrl(pgn)) {
    throw new Error('Enter a valid game URL to import, or paste the raw PGN text.');
  }

  const loader = new Chess();
  try {
    loader.loadPgn(pgn, { strict: false });
  } catch {
    throw new Error(
      'Could not parse that PGN. Check that the moves are valid standard algebraic notation (SAN).',
    );
  }

  const history = loader.history({ verbose: true });
  if (!history || history.length === 0) {
    throw new Error('No moves found in that PGN. Paste a game with at least one move.');
  }

  const rawHeaders = loader.header() || {};
  const initialFen =
    typeof rawHeaders.FEN === 'string' && rawHeaders.FEN.trim()
      ? rawHeaders.FEN.trim()
      : new Chess().fen();

  // Replay from initialFen to guarantee exact legalMoveCount and FENs at every ply.
  const replayer = new Chess();
  try {
    replayer.load(initialFen);
  } catch {
    throw new Error('The starting FEN header in that PGN is invalid.');
  }

  const plies = [];
  for (let i = 0; i < history.length; i += 1) {
    const moveRecord = history[i];
    const fenBefore = replayer.fen();
    const legalMoves = replayer.moves();
    const legalMoveCount = legalMoves.length;

    const applied = replayer.move({
      from: moveRecord.from,
      to: moveRecord.to,
      promotion: moveRecord.promotion || undefined,
    });

    if (!applied) {
      throw new Error(`Illegal move encountered at ply ${i + 1}: ${moveRecord.san}`);
    }

    const uci = `${applied.from}${applied.to}${applied.promotion || ''}`;
    plies.push({
      ply: i + 1,
      moveNumber: Math.floor(i / 2) + 1,
      color: applied.color, // 'w' | 'b'
      san: applied.san,
      uci,
      from: applied.from,
      to: applied.to,
      piece: applied.piece,
      captured: applied.captured || null,
      promotion: applied.promotion || null,
      flags: applied.flags || '',
      fenBefore,
      fenAfter: replayer.fen(),
      legalMoveCount,
      isCheck: replayer.isCheck(),
      isCheckmate: replayer.isCheckmate(),
      isStalemate: replayer.isStalemate(),
      isDraw: replayer.isDraw(),
    });
  }

  const headers = {
    event: rawHeaders.Event || 'Casual Game',
    site: rawHeaders.Site || '',
    date: rawHeaders.Date || rawHeaders.UTCDate || '',
    white: rawHeaders.White || 'White',
    black: rawHeaders.Black || 'Black',
    whiteElo: parseElo(rawHeaders.WhiteElo),
    blackElo: parseElo(rawHeaders.BlackElo),
    result: rawHeaders.Result || '*',
    eco: rawHeaders.ECO || '',
    opening: rawHeaders.Opening || '',
    timeControl: rawHeaders.TimeControl || '',
  };

  return {
    headers,
    initialFen,
    plies,
    totalPlies: plies.length,
    rawPgn: pgn,
  };
}

const MAX_BYTES = 256 * 1024;
const REQUEST_TIMEOUT_MS = 8000;

const LICHESS_ID_RE = /^[A-Za-z0-9]{8}$/;
const CHESSCOM_GAME_RE = /^\/(?:analysis\/)?game\/(live|daily)\/(\d{6,16})(?:\/.*)?$/i;
const CHESSCOM_ALPHABET = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!?';
const PROMO_PIECES = 'qnrb';

export function parseExternalGameUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();

  if (host === 'lichess.org' || host === 'www.lichess.org') {
    const segments = parsed.pathname.split('/').filter(Boolean);
    const candidate = segments[0]?.slice(0, 8);
    if (candidate && LICHESS_ID_RE.test(candidate)) {
      return { source: 'lichess', gameId: candidate };
    }
    return null;
  }

  if (host === 'chess.com' || host === 'www.chess.com') {
    const match = parsed.pathname.match(CHESSCOM_GAME_RE);
    if (match) {
      return {
        source: 'chesscom',
        gameType: match[1].toLowerCase(),
        gameId: match[2],
      };
    }
    return null;
  }

  return null;
}

// Decodes Chess.com callback moveList string into UCI-like move tuples.
function decodeChessComMoveList(encoded) {
  if (typeof encoded !== 'string' || encoded.length % 2 !== 0) return [];
  const moves = [];
  for (let i = 0; i < encoded.length; i += 2) {
    const fromIdx = CHESSCOM_ALPHABET.indexOf(encoded[i]);
    const toIdx = CHESSCOM_ALPHABET.indexOf(encoded[i + 1]);
    if (fromIdx < 0 || fromIdx >= 64) break;
    const from = `${String.fromCharCode(97 + (fromIdx % 8))}${Math.floor(fromIdx / 8) + 1}`;
    if (toIdx >= 0 && toIdx < 64) {
      const to = `${String.fromCharCode(97 + (toIdx % 8))}${Math.floor(toIdx / 8) + 1}`;
      moves.push({ from, to });
    } else if (toIdx >= 64) {
      // Promotion encoding used by Chess.com callback payloads.
      const pieceIdx = Math.floor((toIdx - 64) / 3);
      const promo = PROMO_PIECES[pieceIdx] || 'q';
      const dir = (toIdx - 64) % 3;
      const fileOffset = dir === 0 ? 0 : dir === 1 ? -1 : 1;
      const fromFile = fromIdx % 8;
      const fromRank = Math.floor(fromIdx / 8) + 1;
      const toRank = fromRank === 7 ? 8 : 1;
      const toFile = fromFile + fileOffset;
      if (toFile >= 0 && toFile < 8) {
        const to = `${String.fromCharCode(97 + toFile)}${toRank}`;
        moves.push({ from, to, promotion: promo });
      }
    }
  }
  return moves;
}

async function readBoundedText(response) {
  const reader = response.body?.getReader?.();
  if (!reader) {
    const text = await response.text();
    if (text.length > MAX_BYTES) {
      throw new Error('Game response exceeded size limit.');
    }
    return text;
  }

  const decoder = new TextDecoder('utf-8');
  let total = 0;
  let result = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BYTES) {
      reader.cancel().catch(() => {});
      throw new Error('Game response exceeded size limit.');
    }
    result += decoder.decode(value, { stream: true });
  }
  result += decoder.decode();
  return result;
}

async function fetchLichessPgn(gameId) {
  const apiUrl = `https://lichess.org/game/export/${gameId}?clocks=false&evals=false&literate=false`;
  const res = await fetch(apiUrl, {
    headers: {
      Accept: 'application/x-chess-pgn',
      'User-Agent': 'MateDuel/1.0 (https://chess.parag.uk)',
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (res.status === 404) {
    throw new Error('Lichess game not found. Check the URL and make sure the game is public.');
  }
  if (!res.ok) {
    throw new Error(`Lichess API returned status ${res.status}.`);
  }

  const pgn = (await readBoundedText(res)).trim();
  if (!pgn || pgn.startsWith('<!DOCTYPE') || pgn.startsWith('<html')) {
    throw new Error('Could not read PGN from Lichess. Try pasting the raw PGN directly.');
  }
  return pgn;
}

async function fetchChessComPgn(gameType, gameId, ChessCtor) {
  const apiUrl = `https://www.chess.com/callback/${gameType}/game/${gameId}`;
  const res = await fetch(apiUrl, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'MateDuel/1.0 (https://chess.parag.uk)',
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (res.status === 404) {
    throw new Error('Chess.com game not found. Check the URL and make sure the game is public.');
  }
  if (!res.ok) {
    throw new Error(
      `Chess.com returned status ${res.status}. Try exporting and pasting the raw PGN directly.`,
    );
  }

  const text = await readBoundedText(res);
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Could not parse Chess.com response. Try pasting the raw PGN directly.');
  }

  const game = data?.game;
  if (!game) {
    throw new Error('Chess.com game data was missing. Try pasting the raw PGN directly.');
  }

  if (typeof game.pgn === 'string' && game.pgn.trim()) {
    return game.pgn.trim();
  }

  const headers = game.pgnHeaders || {};
  const moveList = game.moveList;
  if (typeof moveList !== 'string' || !moveList.trim()) {
    throw new Error('Chess.com did not include moves for this game. Try pasting the raw PGN.');
  }

  const uciMoves = decodeChessComMoveList(moveList.trim());
  const startFen = headers.FEN || undefined;
  const chess = startFen ? new ChessCtor(startFen) : new ChessCtor();

  for (const [k, v] of Object.entries(headers)) {
    if (v !== undefined && v !== null) {
      chess.header(k, String(v));
    }
  }

  for (const m of uciMoves) {
    const applied = chess.move(m);
    if (!applied) break;
  }

  if (chess.history().length === 0) {
    throw new Error('Could not decode Chess.com moves. Try exporting and pasting the raw PGN.');
  }

  return chess.pgn();
}

export async function importGamePgnFromUrl(rawUrl, ChessCtor) {
  const ref = parseExternalGameUrl(rawUrl);
  if (!ref) {
    throw new Error(
      'Enter a valid Lichess or Chess.com game URL (for example https://lichess.org/xxxxxxxx or https://www.chess.com/game/live/123456789).',
    );
  }

  if (ref.source === 'lichess') {
    const pgn = await fetchLichessPgn(ref.gameId);
    return { source: 'lichess', gameId: ref.gameId, pgn };
  }

  const pgn = await fetchChessComPgn(ref.gameType, ref.gameId, ChessCtor);
  return { source: 'chesscom', gameId: ref.gameId, pgn };
}

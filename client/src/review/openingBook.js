import { Chess } from 'chess.js';

// Lightweight ECO opening lines (SAN move prefixes -> { eco, name }).
// Kept compact so it bundles cleanly into the client with zero network lookups.
const OPENING_LINES = [
  // e4 openings
  ['e4', 'B00', "King's Pawn Opening"],
  ['e4 e5', 'C20', 'Open Game'],
  ['e4 e5 Nf3', 'C40', "King's Knight Opening"],
  ['e4 e5 Nf3 Nc6', 'C44', "King's Knight Opening"],
  ['e4 e5 Nf3 Nc6 Bc4', 'C50', 'Italian Game'],
  ['e4 e5 Nf3 Nc6 Bc4 Bc5', 'C50', 'Giuoco Piano'],
  ['e4 e5 Nf3 Nc6 Bc4 Bc5 c3', 'C53', 'Giuoco Piano'],
  ['e4 e5 Nf3 Nc6 Bc4 Bc5 d3', 'C50', 'Giuoco Pianissimo'],
  ['e4 e5 Nf3 Nc6 Bc4 Bc5 b4', 'C51', 'Evans Gambit'],
  ['e4 e5 Nf3 Nc6 Bc4 Nf6', 'C55', 'Two Knights Defense'],
  ['e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5', 'C57', 'Two Knights Attack'],
  ['e4 e5 Nf3 Nc6 Bc4 Nf6 d3', 'C55', 'Italian Game: Two Knights'],
  ['e4 e5 Nf3 Nc6 Bb5', 'C60', 'Ruy Lopez'],
  ['e4 e5 Nf3 Nc6 Bb5 a6', 'C68', 'Ruy Lopez: Morphy Defense'],
  ['e4 e5 Nf3 Nc6 Bb5 a6 Ba4', 'C70', 'Ruy Lopez: Morphy Defense'],
  ['e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6', 'C78', 'Ruy Lopez: Morphy Defense'],
  ['e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O', 'C84', 'Ruy Lopez: Closed'],
  ['e4 e5 Nf3 Nc6 Bb5 a6 Bxc6', 'C68', 'Ruy Lopez: Exchange'],
  ['e4 e5 Nf3 Nc6 Bb5 Nf6', 'C65', 'Ruy Lopez: Berlin Defense'],
  ['e4 e5 Nf3 Nc6 Bb5 f5', 'C63', 'Ruy Lopez: Schliemann'],
  ['e4 e5 Nf3 Nc6 d4', 'C44', 'Scotch Game'],
  ['e4 e5 Nf3 Nc6 d4 exd4 Nxd4', 'C45', 'Scotch Game'],
  ['e4 e5 Nf3 Nc6 Nc3', 'C46', 'Three Knights Opening'],
  ['e4 e5 Nf3 Nc6 Nc3 Nf6', 'C47', 'Four Knights Game'],
  ['e4 e5 Nf3 Nc6 Nc3 Nf6 Bb5', 'C48', 'Four Knights: Spanish'],
  ['e4 e5 Nf3 Nf6', 'C42', 'Petrov Defense'],
  ['e4 e5 Nf3 Nf6 Nxe5', 'C42', 'Petrov Defense'],
  ['e4 e5 Nf3 d6', 'C41', 'Philidor Defense'],
  ['e4 e5 Nc3', 'C25', 'Vienna Game'],
  ['e4 e5 Nc3 Nf6', 'C26', 'Vienna Game'],
  ['e4 e5 Nc3 Nf6 f4', 'C29', 'Vienna Gambit'],
  ['e4 e5 f4', 'C30', "King's Gambit"],
  ['e4 e5 f4 exf4', 'C33', "King's Gambit Accepted"],
  ['e4 e5 Bc4', 'C23', "Bishop's Opening"],
  ['e4 e5 d4', 'C21', 'Center Game'],

  // Sicilian Defense
  ['e4 c5', 'B20', 'Sicilian Defense'],
  ['e4 c5 Nf3', 'B27', 'Sicilian Defense'],
  ['e4 c5 Nf3 d6', 'B50', 'Sicilian Defense'],
  ['e4 c5 Nf3 d6 d4 cxd4 Nxd4', 'B54', 'Sicilian Open'],
  ['e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3', 'B56', 'Sicilian Open'],
  ['e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6', 'B90', 'Sicilian Najdorf'],
  ['e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6', 'B70', 'Sicilian Dragon'],
  ['e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 Nc6', 'B56', 'Sicilian Classical'],
  ['e4 c5 Nf3 Nc6', 'B30', 'Sicilian Defense'],
  ['e4 c5 Nf3 Nc6 d4 cxd4 Nxd4', 'B32', 'Sicilian Open'],
  ['e4 c5 Nf3 Nc6 Bb5', 'B30', 'Sicilian Rossolimo'],
  ['e4 c5 Nf3 e6', 'B40', 'Sicilian Defense'],
  ['e4 c5 Nf3 e6 d4 cxd4 Nxd4', 'B40', 'Sicilian Open'],
  ['e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6', 'B41', 'Sicilian Kan'],
  ['e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6', 'B44', 'Sicilian Taimanov'],
  ['e4 c5 c3', 'B22', 'Sicilian Alapin'],
  ['e4 c5 Nc3', 'B23', 'Sicilian Closed'],
  ['e4 c5 d4', 'B21', 'Sicilian Smith-Morra'],
  ['e4 c5 f4', 'B21', 'Sicilian Grand Prix'],

  // French, Caro-Kann, Scandinavian, Pirc, Alekhine, Modern
  ['e4 e6', 'C00', 'French Defense'],
  ['e4 e6 d4', 'C00', 'French Defense'],
  ['e4 e6 d4 d5', 'C00', 'French Defense'],
  ['e4 e6 d4 d5 Nc3', 'C11', 'French Defense'],
  ['e4 e6 d4 d5 Nc3 Nf6', 'C11', 'French Classical'],
  ['e4 e6 d4 d5 Nc3 Bb4', 'C15', 'French Winawer'],
  ['e4 e6 d4 d5 Nd2', 'C03', 'French Tarrasch'],
  ['e4 e6 d4 d5 e5', 'C02', 'French Advance'],
  ['e4 e6 d4 d5 exd5 exd5', 'C01', 'French Exchange'],
  ['e4 c6', 'B10', 'Caro-Kann Defense'],
  ['e4 c6 d4', 'B12', 'Caro-Kann Defense'],
  ['e4 c6 d4 d5', 'B12', 'Caro-Kann Defense'],
  ['e4 c6 d4 d5 Nc3', 'B15', 'Caro-Kann Classical'],
  ['e4 c6 d4 d5 Nc3 dxe4 Nxe4', 'B15', 'Caro-Kann Classical'],
  ['e4 c6 d4 d5 e5', 'B12', 'Caro-Kann Advance'],
  ['e4 c6 d4 d5 exd5 cxd5', 'B13', 'Caro-Kann Exchange'],
  ['e4 d5', 'B01', 'Scandinavian Defense'],
  ['e4 d5 exd5 Qxd5', 'B01', 'Scandinavian Defense'],
  ['e4 d5 exd5 Nf6', 'B01', 'Scandinavian Modern'],
  ['e4 d6', 'B07', 'Pirc Defense'],
  ['e4 d6 d4 Nf6 Nc3', 'B07', 'Pirc Defense'],
  ['e4 g6', 'B06', 'Modern Defense'],
  ['e4 Nf6', 'B02', 'Alekhine Defense'],
  ['e4 Nf6 e5 Nd5', 'B03', 'Alekhine Defense'],

  // d4 openings
  ['d4', 'A40', "Queen's Pawn Opening"],
  ['d4 d5', 'D00', "Queen's Pawn Game"],
  ['d4 d5 c4', 'D06', "Queen's Gambit"],
  ['d4 d5 c4 dxc4', 'D20', "Queen's Gambit Accepted"],
  ['d4 d5 c4 e6', 'D30', "Queen's Gambit Declined"],
  ['d4 d5 c4 e6 Nc3', 'D35', "Queen's Gambit Declined"],
  ['d4 d5 c4 e6 Nc3 Nf6', 'D37', "Queen's Gambit Declined"],
  ['d4 d5 c4 e6 Nc3 Nf6 Bg5', 'D50', "Queen's Gambit Declined"],
  ['d4 d5 c4 c6', 'D10', 'Slav Defense'],
  ['d4 d5 c4 c6 Nf3', 'D11', 'Slav Defense'],
  ['d4 d5 c4 c6 Nf3 Nf6 Nc3', 'D15', 'Slav Defense'],
  ['d4 d5 c4 c6 Nf3 Nf6 Nc3 e6', 'D43', 'Semi-Slav Defense'],
  ['d4 d5 c4 Nc6', 'D07', 'Chigorin Defense'],
  ['d4 d5 Bf4', 'D02', 'London System'],
  ['d4 d5 Nf3 Nf6 Bf4', 'D02', 'London System'],
  ['d4 d5 Nf3', 'D02', "Queen's Pawn Game"],
  ['d4 Nf6', 'A45', 'Indian Game'],
  ['d4 Nf6 c4', 'A50', 'Indian Game'],
  ['d4 Nf6 c4 g6', 'E60', "King's Indian Defense"],
  ['d4 Nf6 c4 g6 Nc3 Bg7', 'E61', "King's Indian Defense"],
  ['d4 Nf6 c4 g6 Nc3 Bg7 e4 d6', 'E70', "King's Indian Defense"],
  ['d4 Nf6 c4 g6 Nc3 d5', 'D80', 'Grunfeld Defense'],
  ['d4 Nf6 c4 e6', 'E00', 'Indian Game'],
  ['d4 Nf6 c4 e6 Nc3 Bb4', 'E20', 'Nimzo-Indian Defense'],
  ['d4 Nf6 c4 e6 Nf3 b6', 'E12', "Queen's Indian Defense"],
  ['d4 Nf6 c4 e6 Nf3 Bb4+', 'E11', 'Bogo-Indian Defense'],
  ['d4 Nf6 c4 e6 g3', 'E01', 'Catalan Opening'],
  ['d4 Nf6 c4 c5', 'A56', 'Benoni Defense'],
  ['d4 Nf6 c4 c5 d5', 'A60', 'Modern Benoni'],
  ['d4 Nf6 Bg5', 'A45', 'Trompowsky Attack'],
  ['d4 Nf6 Bf4', 'A45', 'London System'],
  ['d4 f5', 'A80', 'Dutch Defense'],
  ['d4 e6', 'A40', 'Horwitz Defense'],

  // Flank openings
  ['c4', 'A10', 'English Opening'],
  ['c4 e5', 'A20', 'English: Reversed Sicilian'],
  ['c4 c5', 'A30', 'English: Symmetrical'],
  ['c4 Nf6', 'A15', 'English Opening'],
  ['Nf3', 'A04', 'Reti Opening'],
  ['Nf3 d5', 'A06', 'Reti Opening'],
  ['Nf3 d5 c4', 'A09', 'Reti Gambit'],
  ['Nf3 Nf6', 'A05', 'Reti Opening'],
  ['f4', 'A02', 'Bird Opening'],
  ['b3', 'A01', 'Nimzo-Larsen Attack'],
  ['g3', 'A00', "King's Fianchetto Opening"],
  ['Nc3', 'A00', 'Van Geet Opening'],
];

const MAX_BOOK_PLY = 12;

function normalizeFenKey(fen) {
  return fen.split(' ').slice(0, 4).join(' ');
}

let cachedBookByFen = null;
const cachedBookByMoves = new Map(
  OPENING_LINES.map(([moves, eco, name]) => [moves, { eco, name }]),
);

function getBookByFen() {
  if (cachedBookByFen) return cachedBookByFen;
  const map = new Map();
  for (const [line, eco, name] of OPENING_LINES) {
    try {
      const chess = new Chess();
      const tokens = line.split(' ');
      for (const san of tokens) {
        if (!chess.move(san)) break;
      }
      const key = normalizeFenKey(chess.fen());
      if (!map.has(key)) {
        map.set(key, { eco, name });
      }
    } catch {
      // Ignore malformed entry if any.
    }
  }
  cachedBookByFen = map;
  return map;
}

/**
 * Looks up an opening entry by resulting FEN or SAN prefix (only for early plies).
 */
export function lookupOpening({ fenAfter, ply, sanPrefix = '' }) {
  if (ply > MAX_BOOK_PLY) return null;
  if (sanPrefix && cachedBookByMoves.has(sanPrefix)) {
    return cachedBookByMoves.get(sanPrefix);
  }
  if (fenAfter) {
    const byFen = getBookByFen().get(normalizeFenKey(fenAfter));
    if (byFen) return byFen;
  }
  return null;
}

/**
 * Returns the latest recognized opening name/ECO reached in a sequence of plies.
 */
export function detectGameOpening(plies, headerEco = '', headerOpening = '') {
  let latest = null;
  const prefix = [];
  for (const ply of plies) {
    if (ply.ply > MAX_BOOK_PLY) break;
    prefix.push(ply.san);
    const entry = lookupOpening({
      fenAfter: ply.fenAfter,
      ply: ply.ply,
      sanPrefix: prefix.join(' '),
    });
    if (entry) latest = entry;
  }
  if (latest) return latest;
  if (headerOpening || headerEco) {
    return { eco: headerEco || '', name: headerOpening || headerEco };
  }
  return null;
}

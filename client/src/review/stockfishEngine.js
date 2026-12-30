import { Chess } from 'chess.js';

function parseUciInfoLine(line) {
  if (!line.startsWith('info ')) return null;
  if (line.includes('lowerbound') || line.includes('upperbound')) return null;

  const depthMatch = line.match(/\bdepth\s+(\d+)/);
  const multipvMatch = line.match(/\bmultipv\s+(\d+)/);
  const scoreMatch = line.match(/\bscore\s+(cp|mate)\s+(-?\d+)/);
  const pvMatch = line.match(/\bpv\s+(.+)$/);

  if (!depthMatch || !scoreMatch || !pvMatch) return null;

  const pvMoves = pvMatch[1].trim().split(/\s+/);
  if (!pvMoves[0]) return null;

  return {
    depth: Number(depthMatch[1]),
    multipv: multipvMatch ? Number(multipvMatch[1]) : 1,
    score: {
      type: scoreMatch[1],
      value: Number(scoreMatch[2]),
    },
    move: pvMoves[0],
    pv: pvMoves,
  };
}

/**
 * Lightweight Promise wrapper over the single-threaded Stockfish WASM Web Worker.
 * Runs 100% client-side with zero backend CPU usage and no COOP/COEP headers.
 */
export class StockfishEngine {
  constructor() {
    this.worker = null;
    this.readyPromise = null;
    this.activeReject = null;
    this.lineHandler = null;
  }

  async init() {
    if (this.readyPromise) return this.readyPromise;

    this.readyPromise = new Promise((resolve, reject) => {
      try {
        this.worker = new Worker('/stockfish/stockfish.wasm.js');
      } catch (err) {
        reject(new Error(`Could not start Stockfish engine: ${err?.message || err}`));
        return;
      }

      let sawUciOk = false;

      const onBootMessage = (e) => {
        const line = typeof e.data === 'string' ? e.data.trim() : '';
        if (line === 'uciok' && !sawUciOk) {
          sawUciOk = true;
          this.worker.postMessage('setoption name Hash value 32');
          this.worker.postMessage('setoption name MultiPV value 2');
          this.worker.postMessage('isready');
        } else if (line === 'readyok' && sawUciOk) {
          this.worker.removeEventListener('message', onBootMessage);
          this.worker.addEventListener('message', (evt) => {
            const msg = typeof evt.data === 'string' ? evt.data.trim() : '';
            if (this.lineHandler) this.lineHandler(msg);
          });
          resolve();
        }
      };

      this.worker.addEventListener('message', onBootMessage);
      this.worker.addEventListener('error', (err) => {
        reject(new Error(`Stockfish worker error: ${err?.message || 'failed to load'}`));
      });
      this.worker.postMessage('uci');
    });

    return this.readyPromise;
  }

  /**
   * Evaluates a FEN from the side-to-move's perspective, returning up to `multiPv` lines.
   */
  async analyzePosition(fen, { depth = 14, movetimeMs = 2200, multiPv = 2, signal } = {}) {
    if (signal?.aborted) {
      throw new DOMException('Analysis cancelled', 'AbortError');
    }

    // Short-circuit terminal positions without querying Stockfish.
    try {
      const check = new Chess(fen);
      if (check.isCheckmate()) {
        return {
          lines: [{ multipv: 1, depth, score: { type: 'mate', value: 0, winner: false }, move: null, pv: [] }],
        };
      }
      if (check.isStalemate() || check.isInsufficientMaterial() || check.isThreefoldRepetition()) {
        return {
          lines: [{ multipv: 1, depth, score: { type: 'cp', value: 0 }, move: null, pv: [] }],
        };
      }
    } catch {
      // Fall through to Stockfish if chess.js check fails.
    }

    await this.init();

    if (signal?.aborted) {
      throw new DOMException('Analysis cancelled', 'AbortError');
    }

    return new Promise((resolve, reject) => {
      const bestByPv = new Map();
      let settled = false;

      const finish = (fn, arg) => {
        if (settled) return;
        settled = true;
        this.lineHandler = null;
        this.activeReject = null;
        if (signal) signal.removeEventListener('abort', onAbort);
        clearTimeout(safetyTimer);
        fn(arg);
      };

      const onAbort = () => {
        try {
          this.worker?.postMessage('stop');
        } catch {
          // Ignore stop errors.
        }
        finish(reject, new DOMException('Analysis cancelled', 'AbortError'));
      };

      // Safety fallback in case a position stalls beyond movetimeMs.
      const safetyTimer = setTimeout(() => {
        try {
          this.worker?.postMessage('stop');
        } catch {
          // Ignore.
        }
        const lines = [...bestByPv.values()].sort((a, b) => a.multipv - b.multipv);
        finish(resolve, { lines });
      }, Math.max(4000, movetimeMs + 3000));

      this.activeReject = onAbort;
      if (signal) signal.addEventListener('abort', onAbort, { once: true });

      let searchStarted = false;

      this.lineHandler = (line) => {
        // Wait for readyok to flush any stale info/bestmove lines from the prior command.
        if (!searchStarted) {
          if (line === 'readyok') {
            searchStarted = true;
            this.worker.postMessage(`setoption name MultiPV value ${multiPv}`);
            this.worker.postMessage(`position fen ${fen}`);
            this.worker.postMessage(`go depth ${depth} movetime ${movetimeMs}`);
          }
          return;
        }

        const parsed = parseUciInfoLine(line);
        if (parsed && parsed.multipv <= multiPv) {
          const prev = bestByPv.get(parsed.multipv);
          if (!prev || parsed.depth >= prev.depth) {
            bestByPv.set(parsed.multipv, parsed);
          }
          return;
        }

        if (line.startsWith('bestmove')) {
          const parts = line.split(/\s+/);
          const bestMove = parts[1] && parts[1] !== '(none)' ? parts[1] : null;
          const lines = [...bestByPv.values()].sort((a, b) => a.multipv - b.multipv);
          if (lines.length === 0 && bestMove) {
            lines.push({
              multipv: 1,
              depth: 1,
              score: { type: 'cp', value: 0 },
              move: bestMove,
              pv: [bestMove],
            });
          } else if (lines[0] && !lines[0].move && bestMove) {
            lines[0].move = bestMove;
          }
          finish(resolve, { lines, bestMove });
        }
      };

      this.worker.postMessage('stop');
      this.worker.postMessage('isready');
    });
  }

  terminate() {
    if (this.activeReject) {
      this.activeReject();
      this.activeReject = null;
    }
    this.lineHandler = null;
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.readyPromise = null;
  }
}

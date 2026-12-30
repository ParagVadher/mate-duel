import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  classifyMove,
  computeReviewSummary,
  expectedPoints,
  negateEval,
  uciToSan,
} from '../review/classifyMove.js';
import { detectGameOpening, lookupOpening } from '../review/openingBook.js';
import { looksLikeGameUrl, normalizeGameUrl, parsePgnGame } from '../review/pgnParser.js';
import { StockfishEngine } from '../review/stockfishEngine.js';

export const SAMPLE_OPERA_GAME_PGN = `[Event "Paris Opera Game"]
[Site "Paris"]
[Date "1858.11.02"]
[White "Paul Morphy"]
[Black "Duke Karl / Count Isouard"]
[WhiteElo "2550"]
[BlackElo "1800"]
[Result "1-0"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`;

function movetimeForDepth(depth) {
  if (depth <= 10) return 900;
  if (depth <= 12) return 1400;
  if (depth <= 14) return 2200;
  if (depth <= 16) return 3400;
  return 5200;
}

function toWhiteEval(evalScore, sideToMove) {
  if (!evalScore) return { type: 'cp', value: 0 };
  return sideToMove === 'w' ? evalScore : negateEval(evalScore);
}

export function useGameReview() {
  const [input, setInput] = useState('');
  const [depth, setDepth] = useState(14);
  const [status, setStatus] = useState('idle'); // 'idle' | 'importing' | 'analyzing' | 'done' | 'error'
  const [error, setError] = useState('');
  const [game, setGame] = useState(null);
  const [opening, setOpening] = useState(null);
  const [moves, setMoves] = useState([]);
  const [evalTimeline, setEvalTimeline] = useState([]); // White-perspective eval at ply 0..N
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [currentPly, setCurrentPly] = useState(0);
  const [flipped, setFlipped] = useState(false);

  const engineRef = useRef(null);
  const abortRef = useRef(null);

  const cancelAnalysis = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setStatus((prev) => (prev === 'analyzing' || prev === 'importing' ? 'done' : prev));
  }, []);

  useEffect(() => {
    return () => {
      if (abortRef.current) abortRef.current.abort();
      if (engineRef.current) {
        engineRef.current.terminate();
        engineRef.current = null;
      }
    };
  }, []);

  const summary = useMemo(() => computeReviewSummary(moves), [moves]);

  const startReview = useCallback(
    async (rawOverride = null, depthOverride = null) => {
      const targetInput = (rawOverride !== null ? rawOverride : input).trim();
      const targetDepth = Number(depthOverride !== null ? depthOverride : depth) || 14;

      if (!targetInput) {
        setError('Paste a PGN or a Lichess / Chess.com game URL to start reviewing.');
        setStatus('error');
        return;
      }

      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }

      const controller = new AbortController();
      abortRef.current = controller;
      const { signal } = controller;

      setError('');
      let pgnText = targetInput;

      // Step 1: Fetch PGN from server proxy if input looks like a game URL.
      if (looksLikeGameUrl(targetInput)) {
        setStatus('importing');
        try {
          const url = normalizeGameUrl(targetInput);
          const res = await fetch(`/api/import-game?url=${encodeURIComponent(url)}`, { signal });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(data.error || 'Could not import game from URL.');
          }
          if (!data.pgn) {
            throw new Error('No PGN was returned for that URL.');
          }
          pgnText = data.pgn;
          setInput(data.pgn);
        } catch (err) {
          if (err?.name === 'AbortError') return;
          setError(err?.message || 'Could not import game from URL.');
          setStatus('error');
          return;
        }
      }

      // Step 2: Parse PGN locally with chess.js.
      let parsed;
      try {
        parsed = parsePgnGame(pgnText);
      } catch (err) {
        setError(err?.message || 'Could not parse PGN.');
        setStatus('error');
        return;
      }

      const detectedOpening = detectGameOpening(
        parsed.plies,
        parsed.headers.eco,
        parsed.headers.opening,
      );

      // Initialize pending move entries immediately so the board is interactive right away.
      const pendingMoves = parsed.plies.map((p) => ({
        ply: p.ply,
        moveNumber: p.moveNumber,
        color: p.color,
        san: p.san,
        uci: p.uci,
        from: p.from,
        to: p.to,
        fen: p.fenAfter,
        fenBefore: p.fenBefore,
        classification: null,
        bestMove: null,
        bestMoveUci: null,
        evalBefore: null,
        evalAfter: null,
        evalBeforeWhite: null,
        evalAfterWhite: null,
        expectedPointsBefore: null,
        expectedPointsAfter: null,
        expectedPointsLost: 0,
        explanation: 'Analyzing...',
      }));

      setGame(parsed);
      setOpening(detectedOpening);
      setMoves(pendingMoves);
      setEvalTimeline([{ type: 'cp', value: 20 }]);
      setProgress({ current: 0, total: parsed.plies.length });
      setCurrentPly(0);
      setFlipped(false);
      setStatus('analyzing');

      if (!engineRef.current) {
        engineRef.current = new StockfishEngine();
      }
      const engine = engineRef.current;
      const movetimeMs = movetimeForDepth(targetDepth);

      try {
        // Evaluate initial position once.
        const posResults = [];
        const firstPos = await engine.analyzePosition(parsed.initialFen, {
          depth: targetDepth,
          movetimeMs,
          multiPv: 2,
          signal,
        });
        posResults.push(firstPos);

        const timeline = [toWhiteEval(firstPos.lines[0]?.score, parsed.initialFen.split(' ')[1] || 'w')];
        setEvalTimeline([...timeline]);

        const sanPrefix = [];
        let prevOppClass = null;
        let prevOppEvalBefore = null;
        const analyzedMoves = [...pendingMoves];

        for (let i = 0; i < parsed.plies.length; i += 1) {
          if (signal.aborted) return;

          const plyData = parsed.plies[i];
          sanPrefix.push(plyData.san);
          const beforeResult = posResults[i];

          // Evaluate position AFTER ply i (which doubles as position BEFORE ply i+1!).
          let afterResult;
          if (plyData.isCheckmate) {
            afterResult = {
              lines: [
                {
                  multipv: 1,
                  depth: targetDepth,
                  score: { type: 'mate', value: 0, winner: false },
                  move: null,
                  pv: [],
                },
              ],
            };
          } else {
            afterResult = await engine.analyzePosition(plyData.fenAfter, {
              depth: targetDepth,
              movetimeMs,
              multiPv: 2,
              signal,
            });
          }
          posResults.push(afterResult);

          const bestLine = beforeResult.lines[0] || { score: { type: 'cp', value: 0 }, move: null };
          const secondLine = beforeResult.lines[1] || null;

          // Score from the moving player's perspective.
          const bestEval = bestLine.score;
          const secondBestEval = secondLine?.score || null;
          const playedEval = plyData.isCheckmate
            ? { type: 'mate', value: 0, winner: true }
            : negateEval(afterResult.lines[0]?.score || { type: 'cp', value: 0 });

          const bestMoveUci = bestLine.move || null;
          const bestMoveSan = bestMoveUci ? uciToSan(plyData.fenBefore, bestMoveUci) : null;

          const bookEntry = lookupOpening({
            fenAfter: plyData.fenAfter,
            ply: plyData.ply,
            sanPrefix: sanPrefix.join(' '),
          });

          const playerElo =
            plyData.color === 'w' ? parsed.headers.whiteElo : parsed.headers.blackElo;

          const classified = classifyMove({
            san: plyData.san,
            uci: plyData.uci,
            fenBefore: plyData.fenBefore,
            bestMoveUci,
            bestMoveSan,
            bestEval,
            secondBestEval,
            playedEval,
            legalMoveCount: plyData.legalMoveCount,
            isBook: Boolean(bookEntry),
            bookEntry,
            prevOpponentClassification: prevOppClass,
            prevOpponentEvalBefore: prevOppEvalBefore,
            playerElo,
          });

          const evalBeforeWhite = toWhiteEval(bestEval, plyData.color);
          const evalAfterWhite = toWhiteEval(playedEval, plyData.color);
          timeline.push(evalAfterWhite);

          analyzedMoves[i] = {
            ply: plyData.ply,
            moveNumber: plyData.moveNumber,
            color: plyData.color,
            san: plyData.san,
            uci: plyData.uci,
            from: plyData.from,
            to: plyData.to,
            fen: plyData.fenAfter,
            fenBefore: plyData.fenBefore,
            classification: classified.classification,
            bestMove: classified.bestMove,
            bestMoveUci: classified.bestMoveUci,
            evalBefore: bestEval,
            evalAfter: playedEval,
            evalBeforeWhite,
            evalAfterWhite,
            expectedPointsBefore: classified.expectedPointsBefore,
            expectedPointsAfter: classified.expectedPointsAfter,
            expectedPointsLost: classified.expectedPointsLost,
            expectedPointsWhite: expectedPoints(evalAfterWhite),
            explanation: classified.explanation,
          };

          prevOppClass = classified.classification;
          prevOppEvalBefore = bestEval;

          setMoves([...analyzedMoves]);
          setEvalTimeline([...timeline]);
          setProgress({ current: i + 1, total: parsed.plies.length });
        }

        if (!signal.aborted) {
          setStatus('done');
        }
      } catch (err) {
        if (err?.name === 'AbortError') return;
        setError(err?.message || 'Stockfish analysis failed.');
        setStatus('error');
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
      }
    },
    [input, depth],
  );

  const loadSampleAndAnalyze = useCallback(() => {
    setInput(SAMPLE_OPERA_GAME_PGN);
    startReview(SAMPLE_OPERA_GAME_PGN, depth);
  }, [depth, startReview]);

  const resetReview = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setGame(null);
    setOpening(null);
    setMoves([]);
    setEvalTimeline([]);
    setProgress({ current: 0, total: 0 });
    setCurrentPly(0);
    setError('');
    setStatus('idle');
  }, []);

  const exportJson = useCallback(() => {
    if (!game) return;
    const payload = {
      headers: game.headers,
      opening,
      summary,
      moves: moves.map((m) => ({
        ply: m.ply,
        san: m.san,
        fen: m.fen,
        classification: m.classification,
        bestMove: m.bestMove,
        evalBefore: m.evalBefore,
        evalAfter: m.evalAfter,
        expectedPointsLost: m.expectedPointsLost,
        explanation: m.explanation,
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mate-duel-review-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [game, opening, summary, moves]);

  return {
    input,
    setInput,
    depth,
    setDepth,
    status,
    error,
    game,
    opening,
    moves,
    evalTimeline,
    progress,
    summary,
    currentPly,
    setCurrentPly,
    flipped,
    setFlipped,
    startReview,
    loadSampleAndAnalyze,
    cancelAnalysis,
    resetReview,
    exportJson,
  };
}

import { useMemo, useState } from 'react';
import {
  CLASSIFICATION_META,
  expectedPoints,
  formatEval,
} from '../review/classifyMove.js';

function buildSmoothPath(pts) {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  let d = `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  for (let i = 1; i < pts.length; i += 1) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const midX = (prev.x + curr.x) / 2;
    const midY = (prev.y + curr.y) / 2;
    d += ` Q${prev.x.toFixed(1)},${prev.y.toFixed(1)} ${midX.toFixed(1)},${midY.toFixed(1)}`;
  }
  const last = pts[pts.length - 1];
  d += ` L${last.x.toFixed(1)},${last.y.toFixed(1)}`;
  return d;
}

export function EvalGraph({ evalTimeline, moves, currentPly, onSelectPly }) {
  const [hoverPly, setHoverPly] = useState(null);

  const width = 290;
  const height = 96;
  const midY = height / 2;

  const { coords, whiteAreaPath, linePath } = useMemo(() => {
    const total = Math.max(2, evalTimeline.length);
    const pts = evalTimeline.map((ev, idx) => {
      const ep = expectedPoints(ev);
      const x = (idx / Math.max(1, total - 1)) * width;
      const y = (1 - ep) * height;
      return { x, y, ep, ev, idx };
    });

    if (pts.length === 0) {
      return { coords: [], whiteAreaPath: '', linePath: '' };
    }

    const line = buildSmoothPath(pts);
    return {
      coords: pts,
      linePath: line,
      whiteAreaPath: `${line} L${width},${height} L0,${height} Z`,
    };
  }, [evalTimeline]);

  const activeCoord = coords[Math.min(currentPly, coords.length - 1)] || null;
  const hoverCoord = hoverPly !== null && coords[hoverPly] ? coords[hoverPly] : null;
  const shownCoord = hoverCoord || activeCoord;
  const shownPly = hoverPly !== null ? hoverPly : currentPly;
  const shownMove = shownPly > 0 ? moves[shownPly - 1] : null;

  const plyFromPointer = (e) => {
    if (evalTimeline.length <= 1) return 0;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    return Math.round(ratio * (evalTimeline.length - 1));
  };

  const handleClick = (e) => {
    if (!onSelectPly || evalTimeline.length <= 1) return;
    onSelectPly(plyFromPointer(e));
  };

  const handleMove = (e) => {
    if (evalTimeline.length <= 1) return;
    setHoverPly(plyFromPointer(e));
  };

  const metaLabel = shownMove
    ? `${shownMove.moveNumber}${shownMove.color === 'b' ? '...' : '.'} ${shownMove.san}${shownMove.classification ? ` · ${CLASSIFICATION_META[shownMove.classification]?.label || ''}` : ''}`
    : 'Start position';

  const evalReadout = shownCoord ? formatEval(shownCoord.ev) : '0.0';

  return (
    <div className="eval-graph-wrap">
      <div className="eval-graph-header">
        <span className="eval-graph-readout">{metaLabel}</span>
        <span className="eval-graph-score tabular">{evalReadout}</span>
      </div>
      <div className="eval-graph-stage">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
          className="eval-graph-svg"
          role="img"
          aria-label="Evaluation graph"
          onClick={handleClick}
          onMouseMove={handleMove}
          onMouseLeave={() => setHoverPly(null)}
        >
          {/* Black territory background */}
          <rect x={0} y={0} width={width} height={height} fill="var(--graph-black-bg)" />

          {/* Clean solid White advantage silhouette (Chess.com style) */}
          {whiteAreaPath ? (
            <path d={whiteAreaPath} fill="var(--graph-white-fill)" />
          ) : null}

          {/* Subtle midline */}
          <line
            x1={0}
            y1={midY}
            x2={width}
            y2={midY}
            stroke="var(--graph-midline)"
            strokeWidth="1"
          />

          {/* Subtle edge along curve */}
          {linePath ? (
            <path
              d={linePath}
              fill="none"
              stroke="var(--graph-edge)"
              strokeWidth="1.2"
            />
          ) : null}

          {/* Hover line */}
          {hoverCoord && hoverPly !== currentPly ? (
            <line
              x1={hoverCoord.x}
              y1={0}
              x2={hoverCoord.x}
              y2={height}
              stroke="var(--primary)"
              strokeOpacity="0.4"
              strokeWidth="1.25"
            />
          ) : null}

          {/* Active ply indicator line */}
          {activeCoord ? (
            <line
              x1={activeCoord.x}
              y1={0}
              x2={activeCoord.x}
              y2={height}
              stroke="var(--primary)"
              strokeWidth="1.75"
            />
          ) : null}
        </svg>
      </div>
    </div>
  );
}

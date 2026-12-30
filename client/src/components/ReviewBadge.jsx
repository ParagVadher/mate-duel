import { CLASSIFICATION_META } from '../review/classifyMove.js';

function BadgeGlyph({ type }) {
  switch (type) {
    case 'brilliant':
      return <span>!!</span>;
    case 'great':
      return <span>!</span>;
    case 'inaccuracy':
      return <span>?!</span>;
    case 'mistake':
      return <span>?</span>;
    case 'blunder':
      return <span>??</span>;
    case 'best':
      return (
        <svg viewBox="0 0 16 16" width="11" height="11" fill="currentColor" aria-hidden="true">
          <path d="M8 1.4l1.95 4.05 4.45.6-3.25 3.1.8 4.45L8 11.45 4.05 13.6l.8-4.45L1.6 6.05l4.45-.6L8 1.4z" />
        </svg>
      );
    case 'excellent':
      return (
        <svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3.2 8.4l3 3 6.6-6.8" />
        </svg>
      );
    case 'good':
      return (
        <svg viewBox="0 0 16 16" width="8" height="8" fill="currentColor" aria-hidden="true">
          <circle cx="8" cy="8" r="5" />
        </svg>
      );
    case 'miss':
      return (
        <svg viewBox="0 0 16 16" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
          <path d="M4 4l8 8M12 4l-8 8" />
        </svg>
      );
    case 'book':
      return (
        <svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
          <path d="M2.5 3.5h4a1.5 1.5 0 011.5 1.5v8a1.5 1.5 0 00-1.5-1.5h-4v-8zm11 0h-4A1.5 1.5 0 008 5v8a1.5 1.5 0 011.5-1.5h4v-8z" />
        </svg>
      );
    case 'forced':
      return (
        <svg viewBox="0 0 16 16" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 8h10M9 4l4 4-4 4" />
        </svg>
      );
    default:
      return null;
  }
}

export function ReviewBadge({ type, size = 'sm' }) {
  if (!type || !CLASSIFICATION_META[type]) return null;
  const meta = CLASSIFICATION_META[type];
  return (
    <span
      className={`rev-badge rev-${type} rev-badge-${size}`}
      title={meta.label}
      aria-label={meta.label}
    >
      <BadgeGlyph type={type} />
    </span>
  );
}

const COUNT_TONES = {
  brilliant: '#2d9d9a',
  great: '#4c82b8',
  best: '#7ea961',
  excellent: '#8ea86e',
  good: '#a3a68c',
  inaccuracy: '#d4a644',
  mistake: '#d47d3b',
  miss: '#d4625a',
  blunder: '#c94038',
};

export function ReviewLegendRows({ summary }) {
  const keys = [
    'brilliant',
    'great',
    'best',
    'excellent',
    'good',
    'inaccuracy',
    'mistake',
    'miss',
    'blunder',
  ];

  return (
    <div className="rev-breakdown" role="table" aria-label="Move classification breakdown">
      <div className="rev-breakdown-head" role="row">
        <span className="rev-col-label" role="columnheader">Moves</span>
        <span className="rev-col-num" role="columnheader">W</span>
        <span className="rev-col-icon" role="columnheader" aria-hidden="true" />
        <span className="rev-col-num" role="columnheader">B</span>
      </div>
      {keys.map((key) => {
        const meta = CLASSIFICATION_META[key];
        const w = summary.white.counts[key] || 0;
        const b = summary.black.counts[key] || 0;
        const tone = COUNT_TONES[key];
        const isEmpty = w === 0 && b === 0;
        return (
          <div
            key={key}
            role="row"
            className={`rev-breakdown-row${isEmpty ? ' dim' : ''}`}
          >
            <span role="cell" className="rev-col-label">{meta.label}</span>
            <span
              role="cell"
              className={`tabular rev-col-num${w > 0 ? ' active' : ''}`}
              style={w > 0 ? { color: tone } : undefined}
            >
              {w}
            </span>
            <span role="cell" className="rev-col-icon">
              <ReviewBadge type={key} size="sm" />
            </span>
            <span
              role="cell"
              className={`tabular rev-col-num${b > 0 ? ' active' : ''}`}
              style={b > 0 ? { color: tone } : undefined}
            >
              {b}
            </span>
          </div>
        );
      })}
    </div>
  );
}

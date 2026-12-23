const PIECE_GLYPHS = {
  w: { q: '♕', r: '♖', b: '♗', n: '♘' },
  b: { q: '♛', r: '♜', b: '♝', n: '♞' },
};

const PIECE_NAMES = {
  q: 'Queen',
  r: 'Rook',
  b: 'Bishop',
  n: 'Knight',
};

export function PromotionPicker({ color = 'w', onSelect, onCancel }) {
  const glyphs = PIECE_GLYPHS[color] || PIECE_GLYPHS.w;

  return (
    <div className="promotion-backdrop" onClick={onCancel} role="dialog" aria-label="Choose promotion piece">
      <div className="promotion-dialog" onClick={(e) => e.stopPropagation()}>
        <span className="promotion-title">Promote pawn</span>
        <div className="promotion-options">
          {['q', 'r', 'b', 'n'].map((piece) => (
            <button
              key={piece}
              type="button"
              className="promotion-btn"
              onClick={() => onSelect(piece)}
              title={PIECE_NAMES[piece]}
              aria-label={`Promote to ${PIECE_NAMES[piece]}`}
            >
              {glyphs[piece]}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

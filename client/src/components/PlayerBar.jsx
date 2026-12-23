import { countryCodeToFlag, getCountryName } from '../utils/country.js';

export function PlayerBar({
  label,
  muted = false,
  rating,
  country = null,
  score = null,
  sideColor = null,
  statusText = '',
  statusTone = 'default',
  isSelf = false,
  isActive = false,
}) {
  const flag = countryCodeToFlag(country);
  const countryName = getCountryName(country);
  const hasRating = rating !== null && rating !== undefined;
  const hasScore = score !== null && score !== undefined;

  return (
    <div className={`player-bar${isActive ? ' active-turn' : ''}`}>
      <div className="player-meta">
        <div
          className={`avatar${isSelf ? ' self' : ''}`}
          title={countryName || undefined}
          aria-label={countryName || undefined}
        >
          {flag ? (
            <span className="flag-glyph">{flag}</span>
          ) : (
            <span aria-hidden="true">{isSelf ? '♙' : '♟'}</span>
          )}
        </div>

        <div className="player-identity">
          <span className={`player-name${muted ? ' muted' : ''}`}>{label}</span>
          {hasRating || hasScore ? (
            <div className="player-submeta tabular">
              {hasRating ? <span className="player-rating">{rating}</span> : null}
              {hasRating && hasScore ? <span className="meta-dot" aria-hidden="true">·</span> : null}
              {hasScore ? (
                <span className="player-score">{score.toLocaleString()} pts</span>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      <div className={`player-status${statusTone !== 'default' ? ` ${statusTone}` : ''}`}>
        {sideColor ? (
          <span className={`side-swatch ${sideColor}`} aria-label={`${sideColor} pieces`} />
        ) : null}
        {statusText ? <span className="tabular">{statusText}</span> : null}
      </div>
    </div>
  );
}

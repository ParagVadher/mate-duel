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
          <div className="player-badges">
            {rating !== null && rating !== undefined ? (
              <span className="rating-badge tabular">{rating}</span>
            ) : null}
            {score !== null && score !== undefined ? (
              <span className="score-pill tabular">{score.toLocaleString()} pts</span>
            ) : null}
          </div>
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

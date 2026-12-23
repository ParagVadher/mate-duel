export const ELO_K_FACTOR = 32;
export const DEFAULT_RATING = 1200;
export const MIN_RATING = 100;
export const MAX_RATING = 3500;

export function sanitizeRating(raw) {
  const num = Number(raw);
  if (!Number.isFinite(num)) return DEFAULT_RATING;
  return Math.max(MIN_RATING, Math.min(MAX_RATING, Math.round(num)));
}

export function expectedScore(playerRating, opponentRating) {
  return 1 / (1 + 10 ** ((opponentRating - playerRating) / 400));
}

export function calculateEloUpdate(playerRating, opponentRating, actualScore, kFactor = ELO_K_FACTOR) {
  const expected = expectedScore(playerRating, opponentRating);
  const rawDelta = Math.round(kFactor * (actualScore - expected));
  const newRating = Math.max(MIN_RATING, playerRating + rawDelta);
  return {
    newRating,
    delta: newRating - playerRating,
  };
}

export function calculateMatchElo(playerARating, playerBRating, scoreA = 1, kFactor = ELO_K_FACTOR) {
  const playerA = calculateEloUpdate(playerARating, playerBRating, scoreA, kFactor);
  const playerB = calculateEloUpdate(playerBRating, playerARating, 1 - scoreA, kFactor);
  return {
    winner: playerA,
    loser: playerB,
    playerA,
    playerB,
  };
}

export const DEFAULT_BOT_FALLBACK_MIN_MS = 3000;
export const DEFAULT_BOT_FALLBACK_MAX_MS = 7000;
export const DEFAULT_BOT_MIN_DELAY_MS = 4000;
export const DEFAULT_BOT_MAX_DELAY_MS = 12000;

const BOT_COUNTRIES = [
  'US', 'IN', 'GB', 'DE', 'FR', 'ES', 'IT', 'NL', 'PL', 'SE', 'NO', 'CA',
  'BR', 'AR', 'MX', 'AU', 'JP', 'KR', 'CN', 'UA', 'KZ', 'UZ', 'TR', 'RO',
  'CZ', 'HU', 'PH', 'ID', 'VN', 'ZA', 'EG', 'CH', 'AT', 'PT', 'GR', 'IE',
];

export function sanitizeCountryCode(raw) {
  if (typeof raw !== 'string') return null;
  const code = raw.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) ? code : null;
}

/**
 * In-memory FIFO matchmaking queue with cold-start bot fallback.
 * Kept isolated from socket/game logic so rating-based brackets can be
 * introduced later by updating `canMatch(playerA, playerB)`.
 */
export class MatchmakingQueue {
  constructor({
    onHumanMatch,
    onBotMatch,
    botFallbackMs = null,
    botFallbackMinMs = DEFAULT_BOT_FALLBACK_MIN_MS,
    botFallbackMaxMs = DEFAULT_BOT_FALLBACK_MAX_MS,
    botMinDelayMs = DEFAULT_BOT_MIN_DELAY_MS,
    botMaxDelayMs = DEFAULT_BOT_MAX_DELAY_MS,
    rng = Math.random,
  }) {
    this.onHumanMatch = onHumanMatch;
    this.onBotMatch = onBotMatch;
    this.botFallbackMs = botFallbackMs;
    this.botFallbackMinMs = botFallbackMinMs;
    this.botFallbackMaxMs = botFallbackMaxMs;
    this.botMinDelayMs = botMinDelayMs;
    this.botMaxDelayMs = botMaxDelayMs;
    this.rng = rng;

    /** @type {Array<{ socketId: string, rating: number, joinedAt: number, botTimer: NodeJS.Timeout | null }>} */
    this.queue = [];
  }

  nextBotFallbackMs() {
    if (typeof this.botFallbackMs === 'number') {
      return this.botFallbackMs;
    }
    return Math.round(
      this.botFallbackMinMs + this.rng() * (this.botFallbackMaxMs - this.botFallbackMinMs),
    );
  }

  /**
   * Bracket compatibility hook.
   * v1 uses one global bracket so any two queued guests can match.
   */
  canMatch(_playerA, _playerB) {
    return true;
  }

  findMatchIndex(player) {
    return this.queue.findIndex(
      (candidate) => candidate.socketId !== player.socketId && this.canMatch(candidate, player),
    );
  }

  has(socketId) {
    return this.queue.some((entry) => entry.socketId === socketId);
  }

  enqueue(socketId, rating, country = null) {
    if (this.has(socketId)) {
      return { status: 'already_queued' };
    }

    const incoming = {
      socketId,
      rating,
      country: sanitizeCountryCode(country),
      joinedAt: Date.now(),
      botTimer: null,
    };

    const matchIndex = this.findMatchIndex(incoming);
    if (matchIndex !== -1) {
      const [opponent] = this.queue.splice(matchIndex, 1);
      this.clearBotTimer(opponent);
      this.onHumanMatch(opponent, incoming);
      return { status: 'matched' };
    }

    incoming.botTimer = setTimeout(() => {
      this.handleBotFallback(socketId);
    }, this.nextBotFallbackMs());

    this.queue.push(incoming);
    return { status: 'queued' };
  }

  handleBotFallback(socketId) {
    const idx = this.queue.findIndex((entry) => entry.socketId === socketId);
    if (idx === -1) return;

    const [player] = this.queue.splice(idx, 1);
    this.clearBotTimer(player);

    const botDelayMs = Math.round(
      this.botMinDelayMs + this.rng() * (this.botMaxDelayMs - this.botMinDelayMs),
    );
    const ratingSpread = Math.round((this.rng() - 0.5) * 160);
    const botRating = Math.max(100, player.rating + ratingSpread);

    const botCountry = BOT_COUNTRIES[Math.floor(this.rng() * BOT_COUNTRIES.length)];

    this.onBotMatch(player, {
      id: `bot-${Date.now()}-${Math.floor(this.rng() * 1e6)}`,
      rating: botRating,
      country: botCountry,
      isBot: true,
      delayMs: botDelayMs,
    });
  }

  dequeue(socketId) {
    const idx = this.queue.findIndex((entry) => entry.socketId === socketId);
    if (idx === -1) return false;

    const [removed] = this.queue.splice(idx, 1);
    this.clearBotTimer(removed);
    return true;
  }

  clearBotTimer(entry) {
    if (entry.botTimer) {
      clearTimeout(entry.botTimer);
      entry.botTimer = null;
    }
  }

  getSize() {
    return this.queue.length;
  }

  clearAll() {
    for (const entry of this.queue) {
      this.clearBotTimer(entry);
    }
    this.queue = [];
  }
}

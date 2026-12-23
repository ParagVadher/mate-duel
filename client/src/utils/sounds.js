const SOUND_STORAGE_KEY = 'mate_duel_sound';

let audioCtx = null;

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function unlockAudio() {
  getAudioContext();
}

export function loadSoundEnabled() {
  try {
    const saved = window.localStorage.getItem(SOUND_STORAGE_KEY);
    if (saved === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function saveSoundEnabled(enabled) {
  try {
    window.localStorage.setItem(SOUND_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors.
  }
}

function playTone(ctx, freq, startOffset, duration, type = 'sine', peakGain = 0.14) {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

/**
 * Crisp two-note ascending chime for solving a puzzle (checkmate).
 */
export function playCorrectSound() {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    playTone(ctx, 587.33, 0, 0.16, 'triangle', 0.13); // D5
    playTone(ctx, 880.0, 0.08, 0.24, 'triangle', 0.15); // A5
  } catch {
    // Ignore audio errors.
  }
}

/**
 * Subtle crisp tick for a correct intermediate move on M2/M3 puzzles.
 */
export function playStepSound() {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    playTone(ctx, 659.25, 0, 0.08, 'sine', 0.09); // E5
  } catch {
    // Ignore audio errors.
  }
}

/**
 * Soft muted low descending tone for a wrong move or timeout.
 */
export function playWrongSound() {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    playTone(ctx, 220.0, 0, 0.16, 'sawtooth', 0.055); // A3
    playTone(ctx, 164.81, 0.09, 0.22, 'triangle', 0.09); // E3
  } catch {
    // Ignore audio errors.
  }
}

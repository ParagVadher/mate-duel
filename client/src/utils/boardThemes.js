export const BOARD_THEME_STORAGE_KEY = 'mate_duel_board_theme_v2';

export const BOARD_THEMES = [
  { id: 'chestnut', name: 'Chestnut', light: '#ead4b2', dark: '#8d5736' },
  { id: 'walnut', name: 'Walnut', light: '#f0d9b5', dark: '#b58863' },
  { id: 'emerald', name: 'Classic Green', light: '#eeeed2', dark: '#769656' },
  { id: 'slate', name: 'Tournament Slate', light: '#dee3e6', dark: '#6b8199' },
  { id: 'ocean', name: 'Ocean', light: '#e6eff0', dark: '#4f868e' },
  { id: 'rose', name: 'Rosewood', light: '#f0e5e3', dark: '#9d5e64' },
];

export function loadStoredBoardTheme() {
  try {
    const saved = window.localStorage.getItem(BOARD_THEME_STORAGE_KEY);
    if (saved && BOARD_THEMES.some((t) => t.id === saved)) {
      return saved;
    }
  } catch {
    // Ignore storage errors.
  }
  return BOARD_THEMES[0].id;
}

export function saveStoredBoardTheme(id) {
  try {
    window.localStorage.setItem(BOARD_THEME_STORAGE_KEY, id);
  } catch {
    // Ignore storage errors.
  }
}

export function getBoardTheme(id) {
  return BOARD_THEMES.find((t) => t.id === id) || BOARD_THEMES[0];
}

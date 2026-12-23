import { useEffect, useRef, useState } from 'react';
import { BOARD_THEMES } from '../utils/boardThemes.js';

function ThemeIcon({ theme }) {
  if (theme === 'dark') {
    return (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
      </svg>
    );
  }
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  );
}

function SoundIcon({ enabled }) {
  if (enabled) {
    return (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
        <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
        <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
      </svg>
    );
  }
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <line x1="23" y1="9" x2="17" y2="15" />
      <line x1="17" y1="9" x2="23" y2="15" />
    </svg>
  );
}

export function SettingsMenu({
  theme,
  onToggleTheme,
  boardTheme,
  onSelectBoardTheme,
  soundEnabled,
  onToggleSound,
  align = 'left',
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;

    const handlePointerDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div className="settings-menu-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`menu-trigger${open ? ' active' : ''}`}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Appearance and sound settings"
        title="Settings"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="12" cy="5" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="12" cy="19" r="2" />
        </svg>
      </button>

      {open ? (
        <div className={`settings-popover align-${align}`} role="menu" aria-label="Settings">
          <button
            type="button"
            className="menu-row"
            role="menuitem"
            onClick={onToggleTheme}
          >
            <span className="menu-row-left">
              <ThemeIcon theme={theme} />
              <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
            </span>
            <span className="menu-value">{theme === 'dark' ? 'Dark' : 'Light'}</span>
          </button>

          <button
            type="button"
            className="menu-row"
            role="menuitem"
            onClick={onToggleSound}
          >
            <span className="menu-row-left">
              <SoundIcon enabled={soundEnabled} />
              <span>Sound effects</span>
            </span>
            <span className={`menu-value${soundEnabled ? ' on' : ''}`}>
              {soundEnabled ? 'On' : 'Off'}
            </span>
          </button>

          <div className="menu-divider" />

          <div className="menu-section-label">Board theme</div>
          <div className="swatch-row" role="group" aria-label="Board theme">
            {BOARD_THEMES.map((bt) => (
              <button
                key={bt.id}
                type="button"
                className={`board-swatch${boardTheme === bt.id ? ' active' : ''}`}
                onClick={() => onSelectBoardTheme(bt.id)}
                title={bt.name}
                aria-label={`${bt.name} board theme`}
                aria-pressed={boardTheme === bt.id}
              >
                <span className="swatch-half" style={{ background: bt.light }} />
                <span className="swatch-half" style={{ background: bt.dark }} />
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

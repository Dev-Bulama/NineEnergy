import { useEffect, useState } from 'react';

/**
 * Light or dark look for the whole site, saved on this device. Colours live in index.css as
 * CSS variables; sections with dark artwork keep data-theme="dark".
 */
export const THEME_KEY = 'nine_theme';
const EVENT = 'nine-theme';

export function storedTheme() {
  try {
    return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

/** Put the theme on <html> (modals and drawers render outside layouts, so not lower). */
export function applyTheme(theme) {
  const el = document.documentElement;
  if (theme === 'light') el.dataset.theme = 'light';
  else delete el.dataset.theme;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', theme === 'light' ? '#F4F3EF' : '#050505');
}

/** Before the first paint, so light-theme visitors don't see a dark flash. */
export function applyInitialTheme() {
  applyTheme(storedTheme());
}

/** Current theme and a toggle; every toggle on the page stays in step. */
export function useTheme() {
  const [theme, setTheme] = useState(storedTheme);
  useEffect(() => {
    const sync = () => setTheme(storedTheme());
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  const toggle = () => {
    const next = theme === 'light' ? 'dark' : 'light';
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* private mode: still switches for this visit */
    }
    applyTheme(next);
    setTheme(next);
    window.dispatchEvent(new Event(EVENT));
  };
  return { theme, toggle };
}

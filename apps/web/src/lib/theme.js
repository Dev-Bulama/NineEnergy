import { useEffect, useState } from 'react';

/**
 * Light or dark look for the signed-in app and admin (the public site stays dark).
 * Saved on this device only. Colours live in index.css as CSS variables.
 */
export const THEME_KEY = 'nine_theme';
const IN_APP = /^\/(app|admin)(\/|$)/;

export function storedTheme() {
  try {
    return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

/** Put the theme on <html> (modals and drawers render outside the layout, so not lower). */
export function applyTheme(theme) {
  const el = document.documentElement;
  if (theme === 'light') el.dataset.theme = 'light';
  else delete el.dataset.theme;
}

/** Before the first paint, so the app doesn't flash dark for light-theme users. */
export function applyInitialTheme() {
  if (IN_APP.test(window.location.pathname)) applyTheme(storedTheme());
}

/** For the app layout: applies the saved theme while mounted, back to dark when left. */
export function useTheme() {
  const [theme, setTheme] = useState(storedTheme);
  useEffect(() => {
    applyTheme(theme);
    return () => applyTheme('dark');
  }, [theme]);
  const toggle = () => {
    const next = theme === 'light' ? 'dark' : 'light';
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* private mode: still switches for this visit */
    }
    setTheme(next);
  };
  return { theme, toggle };
}

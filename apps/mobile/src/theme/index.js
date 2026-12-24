import { createContext, useContext, useMemo } from 'react';
import { TOKENS } from '@nine/shared';

const c = TOKENS.color;

/** Same palettes as the website (apps/web/src/index.css). */
export const PALETTES = {
  dark: {
    scheme: 'dark',
    bg: c.bg,
    surface1: c.surface1,
    surface2: c.surface2,
    surface3: c.surface3,
    border: c.border,
    borderStrong: c.borderStrong,
    text: c.text,
    muted: c.textMuted,
    subtle: c.textSubtle,
    primary: c.primary,
    primaryPressed: c.primaryPressed,
    primaryInk: c.primary, // yellow text on the background
    onPrimary: '#000000',
    success: c.success,
    warning: c.warning,
    danger: c.danger,
    info: c.info,
    flame: c.accentRed,
  },
  light: {
    scheme: 'light',
    bg: '#F4F3EF',
    surface1: '#FFFFFF',
    surface2: '#F7F6F2',
    surface3: '#EEEDE8',
    border: '#E0DED7',
    borderStrong: '#C9C6BC',
    text: '#171717',
    muted: '#545454',
    subtle: '#636363',
    primary: c.primary,
    primaryPressed: c.primaryPressed,
    primaryInk: '#805600',
    onPrimary: '#000000',
    success: '#15803D',
    warning: '#A64D06',
    danger: '#C41C1C',
    info: '#025C8C',
    flame: c.accentRed,
  },
};

export const RADIUS = TOKENS.radius;
export const SPACE = (n) => n * 4;

export const FONT = {
  heading: { fontWeight: '700' },
  semibold: { fontWeight: '600' },
};

const ThemeContext = createContext({ colors: PALETTES.dark, mode: 'dark', setMode: () => {} });

export function ThemeProvider({ mode, setMode, children }) {
  const value = useMemo(
    () => ({ colors: PALETTES[mode] || PALETTES.dark, mode, setMode }),
    [mode, setMode],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);

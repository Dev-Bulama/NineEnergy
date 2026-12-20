import { TOKENS } from '@nine/shared';

const c = TOKENS.color;

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        bg: c.bg,
        surface: { 1: c.surface1, 2: c.surface2 },
        line: c.border,
        primary: { DEFAULT: c.primary, hover: c.primaryHover },
        flame: c.accentRed,
        wave: c.accentBlue,
        success: c.success,
        danger: c.danger,
        muted: c.textMuted,
      },
      fontFamily: {
        heading: ['Poppins', 'system-ui', 'sans-serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
        script: ['Caveat', 'cursive'],
      },
      borderRadius: { card: '16px', input: '12px' },
      boxShadow: {
        glow: '0 0 24px rgba(255, 193, 7, 0.35)',
        card: 'inset 0 1px 0 rgba(255,255,255,0.04), 0 8px 24px rgba(0,0,0,0.4)',
      },
    },
  },
  plugins: [],
};

import { TOKENS } from '@nine/shared/constants';

const c = TOKENS.color;

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        bg: c.bg,
        surface: { 1: c.surface1, 2: c.surface2, 3: c.surface3 },
        line: { DEFAULT: c.border, strong: c.borderStrong },
        primary: { DEFAULT: c.primary, hover: c.primaryHover, pressed: c.primaryPressed },
        flame: { DEFAULT: c.accentRed, deep: c.accentRedDeep },
        wave: c.accentBlue,
        success: { DEFAULT: c.success, strong: c.successStrong },
        warning: c.warning,
        danger: { DEFAULT: c.danger, strong: c.dangerStrong },
        info: c.info,
        muted: c.textMuted,
        subtle: c.textSubtle,
      },
      fontFamily: {
        heading: ['Poppins', 'system-ui', 'sans-serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
        script: ['Caveat', 'cursive'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      borderRadius: { card: '16px', input: '12px', chip: '12px' },
      boxShadow: {
        glow: '0 0 0 1px rgba(251,188,4,0.35), 0 8px 28px rgba(251,188,4,0.28)',
        'glow-sm': '0 0 16px rgba(251,188,4,0.25)',
        card: 'inset 0 1px 0 rgba(255,255,255,0.05), 0 10px 30px rgba(0,0,0,0.45)',
      },
      backgroundImage: {
        'card-sheen':
          'linear-gradient(180deg, rgba(255,255,255,0.035) 0%, rgba(255,255,255,0) 40%)',
      },
      keyframes: {
        shimmer: { '100%': { transform: 'translateX(100%)' } },
        'fade-in': { from: { opacity: 0 }, to: { opacity: 1 } },
        'pop-in': {
          from: { opacity: 0, transform: 'translateY(8px) scale(0.98)' },
          to: { opacity: 1, transform: 'none' },
        },
        'slide-in-left': { from: { transform: 'translateX(-100%)' }, to: { transform: 'none' } },
        'slide-in-right': { from: { transform: 'translateX(100%)' }, to: { transform: 'none' } },
        'slide-up': { from: { transform: 'translateY(100%)' }, to: { transform: 'none' } },
        marquee: { from: { transform: 'translateX(0)' }, to: { transform: 'translateX(-50%)' } },
      },
      animation: {
        shimmer: 'shimmer 1.4s infinite',
        'fade-in': 'fade-in 150ms ease-out',
        'pop-in': 'pop-in 180ms ease-out',
        'slide-in-left': 'slide-in-left 220ms ease-out',
        'slide-in-right': 'slide-in-right 220ms ease-out',
        'slide-up': 'slide-up 220ms ease-out',
        marquee: 'marquee 40s linear infinite',
      },
    },
  },
  plugins: [],
};

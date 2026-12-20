export const APP_NAME = 'The Nine Energy';
export const APP_TAGLINE = 'Oil • Gas • Electricity';
export const TIMEZONE = 'Africa/Lagos';
export const CURRENCY = 'NGN';
export const API_PREFIX = '/api/v1';

/** Transaction lifecycle (see PROMPT §4 Orders). */
export const TRANSACTION_STATUSES = Object.freeze([
  'initiated',
  'pending',
  'processing',
  'successful',
  'failed',
  'reversed',
]);

/** Channels an order can originate from. */
export const CHANNELS = Object.freeze(['web', 'ios', 'android', 'api']);

/** Brand design tokens shared by web (Tailwind) and mobile (StyleSheet). */
export const TOKENS = Object.freeze({
  color: {
    bg: '#0A0A0A',
    surface1: '#141414',
    surface2: '#1C1C1C',
    border: '#2A2A2A',
    primary: '#FFC107',
    primaryHover: '#FFB300',
    accentRed: '#E3170A',
    accentBlue: '#1E88E5',
    success: '#22C55E',
    danger: '#EF4444',
    text: '#FFFFFF',
    textMuted: '#A3A3A3',
  },
  radius: { card: 16, input: 12, pill: 999 },
});

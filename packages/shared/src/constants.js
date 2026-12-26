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

/**
 * Brand design tokens shared by web (Tailwind) and mobile (StyleSheet).
 * Values sampled from design/reference/*.png (Stage 1).
 */
export const TOKENS = Object.freeze({
  color: {
    bg: '#050505', // page
    surface1: '#0E0E0E', // cards
    surface2: '#151515', // inputs, chips, nested cards
    surface3: '#1C1C1C', // hover / raised
    border: '#262626',
    borderStrong: '#333333',
    primary: '#FBBC04', // brand yellow (buttons, active nav, highlights)
    primaryHover: '#FFC933',
    primaryPressed: '#E0A800',
    accentRed: '#E3170A', // flame red (ribbons, badges, swooshes)
    accentRedDeep: '#B80000', // alt-landing "Home" pill
    accentBlue: '#1E88E5', // water wave
    success: '#22C55E', // positive text / amounts
    successStrong: '#15803D', // "Success" badge fill (white text ≥ 4.5:1)
    warning: '#F59E0B',
    danger: '#EF4444', // danger text on dark
    dangerStrong: '#DC2626', // danger fills with white text (≥ 4.5:1)
    info: '#38BDF8',
    text: '#FFFFFF',
    textMuted: '#A3A3A3',
    textSubtle: '#8A8A8A',
  },
  radius: { card: 16, input: 12, chip: 12, pill: 999 },
  font: { heading: 'Poppins', body: 'Inter', script: 'Caveat' },
});

/** Nigeria's 36 states and the FCT (marketer sign-up). */
export const NIGERIAN_STATES = [
  'Abia',
  'Adamawa',
  'Akwa Ibom',
  'Anambra',
  'Bauchi',
  'Bayelsa',
  'Benue',
  'Borno',
  'Cross River',
  'Delta',
  'Ebonyi',
  'Edo',
  'Ekiti',
  'Enugu',
  'FCT',
  'Gombe',
  'Imo',
  'Jigawa',
  'Kaduna',
  'Kano',
  'Katsina',
  'Kebbi',
  'Kogi',
  'Kwara',
  'Lagos',
  'Nasarawa',
  'Niger',
  'Ogun',
  'Ondo',
  'Osun',
  'Oyo',
  'Plateau',
  'Rivers',
  'Sokoto',
  'Taraba',
  'Yobe',
  'Zamfara',
];

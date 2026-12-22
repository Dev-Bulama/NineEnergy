/**
 * Where admin-added scripts (chat widgets, analytics) may run. Shared by the API, which
 * injects them into the page and sets the security policy, and the web app, which reloads
 * the page when navigating between a page with scripts and one without.
 *
 * Sign-in, payment, PIN, receipt (electricity tokens, PINs) and ID-document screens never
 * load third-party scripts.
 */
export const SCRIPT_SURFACES = ['public', 'app', 'admin'];

const SCRIPT_FREE = [
  /^\/login\/?$/,
  /^\/signup\/?$/,
  /^\/verify\/?$/,
  /^\/forgot-password\/?$/,
  /^\/reset-password\/?$/,
  /^\/admin\/login\/?$/,
  /^\/app\/buy(\/|$)/,
  /^\/app\/wallet(\/|$)/,
  /^\/app\/scheduled(\/|$)/,
  /^\/app\/transactions\/[^/]+/,
  /^\/app\/settings\/security(\/|$)/,
  /^\/app\/settings\/verification(\/|$)/,
  /^\/admin\/users\/[^/]+/,
  /^\/admin\/transactions\/[^/]+/,
  /^\/preview\//,
  /^\/dev\//,
];

/** Human-readable list for the admin screen. */
export const SCRIPT_FREE_PAGES = [
  'Sign in, sign up, verification and password reset',
  'Buying (every service) and the PIN step',
  'Wallet and adding money',
  'Scheduled purchases',
  'Receipts (they show electricity tokens and PINs)',
  'Security (PIN and password) and identity verification',
  'Admin customer and transaction details',
];

/** Is this path one where scripts must never run? */
export const isScriptFree = (pathname) => SCRIPT_FREE.some((re) => re.test(pathname || '/'));

/** Which surface's scripts a page gets: 'public' | 'app' | 'admin', or null (none). */
export function scriptSurface(pathname) {
  const p = pathname || '/';
  if (isScriptFree(p)) return null;
  if (p === '/admin' || p.startsWith('/admin/')) return 'admin';
  if (p === '/app' || p.startsWith('/app/')) return 'app';
  return 'public';
}

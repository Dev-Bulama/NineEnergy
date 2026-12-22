/**
 * Cookie consent (NDPA). The choice lives in a first-party cookie the server can read, so
 * admin-added analytics and other tracking scripts are left out of the page until a visitor
 * accepts them. Default: essential cookies only. Kept for 6 months, then asked again.
 */
export const CONSENT_COOKIE = 'nine_consent';
export const CONSENT_EVENT = 'nine:consent-settings';
const MAX_AGE = 60 * 60 * 24 * 182;

export function readConsent(cookie = typeof document === 'undefined' ? '' : document.cookie) {
  const m = /(?:^|;\s*)nine_consent=(essential|all)(?:;|$)/.exec(cookie);
  return m ? m[1] : null;
}

export function saveConsent(choice) {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${CONSENT_COOKIE}=${choice}; Max-Age=${MAX_AGE}; Path=/; SameSite=Lax${secure}`;
}

/** Reopen the banner (footer "Cookie settings"). */
export const openConsentSettings = () => window.dispatchEvent(new Event(CONSENT_EVENT));

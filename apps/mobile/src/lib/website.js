import { Linking } from 'react-native';
import { API_URL } from '../config';

/**
 * Address of a website page, for opening in the phone's browser.
 *
 * The app is registered for thenineenergy.com/app/... links (App Links / Universal Links),
 * so opening one of those directly would land back in the app instead of the browser, or
 * bounce between the two. Those pages go through /login?next=…, which the app doesn't
 * claim: a visitor already signed in on the website is sent straight on, inside the page.
 */
export function websiteUrl(path) {
  const p = String(path || '/');
  if (/^\/app(\/|\?|#|$)/.test(p)) return `${API_URL}/login?next=${encodeURIComponent(p)}`;
  return `${API_URL}${p.startsWith('/') ? p : `/${p}`}`;
}

/** Open a website page in the browser. Never throws (no browser, or the user backs out). */
export function openWebsite(path) {
  return Linking.openURL(websiteUrl(path)).catch(() => {});
}

/** Open a full https:// address in the browser. Never throws. */
export function openExternal(url) {
  return Linking.openURL(url).catch(() => {});
}

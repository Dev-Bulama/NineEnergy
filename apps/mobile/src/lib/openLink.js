import { Linking } from 'react-native';
import { API_URL } from '../config';
import { navigationRef } from '../navigation/ref';
import { routeForLink } from './links';
import { openWebsite } from './website';

/**
 * Open a website path (from a push, a deep link or a banner) on the right app screen. Until
 * someone is signed in and the app is ready, the link waits and opens right after sign-in.
 */
let ready = false;
let pending = null;

export function setLinkTarget(isReady) {
  ready = isReady;
  if (ready && pending) {
    const p = pending;
    pending = null;
    go(p);
  }
}

function go(route) {
  if (route.screen === 'Tabs') navigationRef.navigate('Tabs', route.params);
  else navigationRef.navigate(route.screen, route.params);
}

/** @returns {boolean} whether the link is one the app handles */
export function openLink(link) {
  const route = routeForLink(link);
  if (!route) {
    if (typeof link === 'string' && link.startsWith('/')) openWebsite(link);
    return false;
  }
  if (ready && navigationRef.isReady()) go(route);
  else pending = route;
  return true;
}

/** Turn an incoming URL (thenineenergy://app/..., https://thenineenergy.com/app/...) into a path. */
export function pathFromUrl(url) {
  const u = String(url || '');
  const site = API_URL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(
    `^(?:thenineenergy:\\/\\/|https:\\/\\/(?:www\\.)?thenineenergy\\.com|${site})(\\/?[^#]*)`,
    'i',
  ).exec(u);
  if (!m) return null;
  const path = m[1].startsWith('/') ? m[1] : `/${m[1]}`;
  return /^\/app(\/|\?|$)/.test(path) ? path : null;
}

/** Listen for links that open the app (cold start and while running). */
export function listenForLinks() {
  Linking.getInitialURL()
    .then((url) => {
      const p = pathFromUrl(url);
      if (p) openLink(p);
    })
    .catch(() => {});
  const sub = Linking.addEventListener('url', ({ url }) => {
    const p = pathFromUrl(url);
    if (p) openLink(p);
  });
  return () => sub.remove();
}

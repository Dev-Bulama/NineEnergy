import { useEffect } from 'react';
import { Platform } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { API_URL } from '../config';
import { useBootstrap } from './catalogue';
import { routeForLink } from './links';
import { openWebsite, openExternal } from './website';

const PLATFORM = Platform.OS === 'ios' ? 'ios' : 'android';

/**
 * Banners set up in Admin › Content for this platform (marquee, announcements, home slider,
 * inline banners, pop-ups). The server applies audience, schedule and frequency caps; the
 * feed is reloaded when the content version in /bootstrap moves on.
 */
export function usePlacements() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['placements'],
    queryFn: () => api(`/content/placements?platform=${PLATFORM}&viewer=account`),
    staleTime: 60_000,
  });
  const version = useBootstrap().data?.contentVersion;
  const have = q.data?.version;
  useEffect(() => {
    if (version != null && have != null && Number(version) > Number(have))
      qc.invalidateQueries({ queryKey: ['placements'] });
  }, [version, have, qc]);
  return q;
}

// Impressions, clicks and dismissals are batched: up to 20 a request, sent shortly after.
let queue = [];
let timer = null;
function flush() {
  clearTimeout(timer);
  timer = null;
  while (queue.length) {
    const events = queue.splice(0, 20);
    api('/content/events', { method: 'POST', body: { platform: PLATFORM, events } }).catch(
      () => {},
    );
  }
}
export function track(bannerId, type) {
  if (!bannerId) return;
  queue.push({ bannerId, type });
  if (queue.length >= 20) flush();
  else timer ??= setTimeout(flush, 1500);
}

/** Absolute URL for a banner image (the API gives site-relative /media paths). */
export function imageUri(image) {
  const p = image?.mobileFallback || image?.mobile || image?.fallback;
  if (!p) return null;
  return /^https?:\/\//.test(p) ? p : `${API_URL}${p}`;
}

/** Follow a banner's button: a service, an app screen, the website, or an outside page. */
export function openCta(navigation, banner) {
  const cta = banner?.cta;
  if (!cta) return;
  track(banner.id, 'click');
  if (cta.kind === 'service')
    return navigation.navigate('Buy', {
      category: cta.category,
      service: cta.service || undefined,
    });
  if (cta.kind === 'internal') {
    const r = routeForLink(cta.href);
    if (r) return navigation.navigate(r.screen, r.params);
    return openWebsite(cta.href);
  }
  if (cta.kind === 'external' && /^https:\/\//.test(cta.href)) return openExternal(cta.href);
}

// Pop-ups and bars already shown since the app started (the server caps the rest).
export const seenThisSession = new Set();

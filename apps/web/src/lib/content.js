import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api.js';
import { useAuth } from './auth.jsx';
import { useBootstrap } from './queries.js';

/**
 * Banners from the content engine. One feed per viewer (signed in or not), refreshed when the
 * server's content version moves on (bootstrap, or the live `content` event for signed-in
 * users), and when the window regains focus.
 */
export function usePlacements() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const key = ['placements', user?.id ?? 'visitor'];
  const q = useQuery({
    queryKey: key,
    // Signed-in feeds use their own URL: the visitors' feed is cached by the browser for a
    // minute, and must not be reused right after signing in.
    queryFn: ({ signal }) =>
      api(`/content/placements?platform=web${user ? '&viewer=account' : ''}`, { signal }),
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

const VID = 'nine.vid';
/** Anonymous visitor id for unique-viewer counts. Random, kept in this browser only. */
export function visitorId() {
  try {
    let v = localStorage.getItem(VID);
    if (!v) {
      v = (crypto.randomUUID?.() || `${Date.now()}${Math.random()}`).replace(/[^\w-]/g, '');
      localStorage.setItem(VID, v.slice(0, 40));
    }
    return localStorage.getItem(VID);
  } catch {
    return undefined;
  }
}

// Events are batched (up to 20 a request) and flushed shortly after, or when the page hides.
let queue = [];
let timer = null;
function flush(keepalive = false) {
  clearTimeout(timer);
  timer = null;
  while (queue.length) {
    const events = queue.splice(0, 20);
    api('/content/events', {
      method: 'POST',
      keepalive,
      body: { platform: 'web', visitorId: visitorId(), events },
    }).catch(() => {});
  }
}
if (typeof window !== 'undefined')
  window.addEventListener('pagehide', () => queue.length && flush(true));

export function track(bannerId, type) {
  queue.push({ bannerId, type });
  if (queue.length >= 20) flush();
  else timer ??= setTimeout(flush, 1500);
}

/** Records one impression per mount, once half the element has been on screen. */
export function useImpression(banner) {
  const ref = useRef(null);
  const id = banner?.id;
  useEffect(() => {
    const el = ref.current;
    if (!el || !id) return undefined;
    if (typeof IntersectionObserver === 'undefined') {
      track(id, 'impression');
      return undefined;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          track(id, 'impression');
          io.disconnect();
        }
      },
      { threshold: 0.5 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [id]);
  return ref;
}

// "Every session" pop-ups and dismissed bars for visitors without an account live in the browser.
const store = (kind) => (kind === 'session' ? globalThis.sessionStorage : globalThis.localStorage);
export function remembered(kind, name) {
  try {
    return JSON.parse(store(kind)?.getItem(name) || '[]');
  } catch {
    return [];
  }
}
export function remember(kind, name, id) {
  try {
    const list = remembered(kind, name).filter((x) => x !== id);
    store(kind)?.setItem(name, JSON.stringify([...list.slice(-49), id]));
  } catch {
    /* storage full or blocked: the server-side caps still apply */
  }
}

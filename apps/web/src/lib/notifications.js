import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient, useInfiniteQuery } from '@tanstack/react-query';
import { api, API_BASE } from './api.js';

/** Unread count. Polls every minute unless the live stream is connected. */
export function useUnread(live) {
  return useQuery({
    queryKey: ['unread'],
    queryFn: ({ signal }) => api('/notifications/unread-count', { signal }).then((r) => r.unread),
    refetchInterval: live ? false : 60_000,
    staleTime: 15_000,
  });
}

export const useNotifications = (filter = {}) =>
  useInfiniteQuery({
    queryKey: ['notifications', filter],
    queryFn: ({ pageParam, signal }) => {
      const qs = new URLSearchParams(
        Object.entries({ ...filter, before: pageParam }).filter(([, v]) => v != null && v !== ''),
      ).toString();
      return api(`/notifications?${qs}`, { signal });
    },
    initialPageParam: undefined,
    getNextPageParam: (last) => last.nextBefore ?? undefined,
  });

/**
 * Live notifications over Server-Sent Events. On each new notification it refreshes the data
 * it affects and calls `onNotification` (for a toast). When the stream can't stay open
 * (session expired, proxy without SSE), it returns live=false and the unread query polls.
 */
export function useNotificationStream(onNotification) {
  const qc = useQueryClient();
  const [live, setLive] = useState(false);
  const cb = useRef(onNotification);
  cb.current = onNotification;

  useEffect(() => {
    if (typeof EventSource === 'undefined') return undefined;
    let es;
    let retry;
    let closed = false;
    const open = () => {
      es = new EventSource(`${API_BASE}/notifications/stream`, { withCredentials: true });
      es.addEventListener('open', () => setLive(true));
      // Banners changed: refetch the content feed (pop-ups, slides, bars).
      es.addEventListener('content', () => qc.invalidateQueries({ queryKey: ['placements'] }));
      es.addEventListener('unread', (e) => qc.setQueryData(['unread'], JSON.parse(e.data).unread));
      es.addEventListener('notification', (e) => {
        const n = JSON.parse(e.data);
        qc.invalidateQueries({ queryKey: ['notifications'] });
        qc.invalidateQueries({ queryKey: ['dashboard'] });
        if (['transactions', 'wallet', 'reminders'].includes(n.category)) {
          qc.invalidateQueries({ queryKey: ['wallet'] });
          qc.invalidateQueries({ queryKey: ['transactions'] });
        }
        if (n.category === 'support') qc.invalidateQueries({ queryKey: ['tickets'] });
        if (n.type?.startsWith('staff_')) qc.invalidateQueries({ queryKey: ['staff-messages'] });
        cb.current?.(n);
      });
      es.addEventListener('error', () => {
        setLive(false);
        if (es.readyState === EventSource.CLOSED && !closed) {
          // Usually an expired access token: a normal API call refreshes the session.
          retry = setTimeout(async () => {
            await qc.refetchQueries({ queryKey: ['unread'] }).catch(() => {});
            if (!closed) open();
          }, 30_000);
        }
      });
    };
    open();
    return () => {
      closed = true;
      clearTimeout(retry);
      es?.close();
    };
  }, [qc]);
  return live;
}

export async function markRead(qc, id) {
  const r = await api(`/notifications/${id}/read`, { method: 'POST' });
  qc.setQueryData(['unread'], r.unread);
  qc.invalidateQueries({ queryKey: ['notifications'] });
}

export async function markAllRead(qc) {
  await api('/notifications/read-all', { method: 'POST' });
  qc.setQueryData(['unread'], 0);
  qc.invalidateQueries({ queryKey: ['notifications'] });
  qc.invalidateQueries({ queryKey: ['dashboard'] });
}

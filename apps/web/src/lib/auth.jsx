import { createContext, useCallback, useContext, useEffect, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, setSessionEndedHandler } from './api.js';

const AuthContext = createContext(null);
/** Query keys safe to keep across sign-out (public content). */
const PUBLIC_KEYS = new Set([
  'bootstrap',
  'blocks',
  'page',
  'faqs',
  'service-pages',
  'auth-config',
]);
const hasSessionHint = () => /(?:^|; )nine_s=1/.test(document.cookie);

/**
 * Current user from GET /auth/me (null when signed out). Visitors without the session-hint
 * cookie never hit the API. Exposes helpers that keep the cache in sync after auth calls.
 */
export function AuthProvider({ children }) {
  const qc = useQueryClient();
  const me = useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      if (!hasSessionHint()) return null;
      try {
        return (await api('/auth/me')).user;
      } catch (e) {
        if (e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 60_000,
    retry: false,
  });

  useEffect(() => {
    setSessionEndedHandler(() => qc.setQueryData(['me'], null));
  }, [qc]);

  const setUser = useCallback((user) => qc.setQueryData(['me'], user), [qc]);

  const logout = useCallback(async () => {
    try {
      await api('/auth/logout', { method: 'POST' });
    } finally {
      // Null the user first (keeps the observer attached), then drop private data only.
      qc.setQueryData(['me'], null);
      qc.removeQueries({
        predicate: (q) => !PUBLIC_KEYS.has(q.queryKey[0]) && q.queryKey[0] !== 'me',
      });
    }
  }, [qc]);

  const value = useMemo(
    () => ({ user: me.data ?? null, loading: me.isPending, setUser, logout, refetch: me.refetch }),
    [me.data, me.isPending, setUser, logout, me.refetch],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

/** Where to send a user after signing in. Only same-site relative paths are honoured. */
export function safeNext(next, fallback = '/app') {
  return typeof next === 'string' && /^\/(?!\/)[\w\-/?=&%.]*$/.test(next) ? next : fallback;
}

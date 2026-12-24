import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, onApiEvent } from '../api/client';
import { clearBiometricPin } from './biometricPin';
import { clearTokens, getTokens, setTokens, setTrustToken } from './storage';

const AuthContext = createContext(null);

/**
 * Who is signed in. `status`: 'loading' → 'signedOut' | 'signedIn'.
 * The user object is the same shape the website gets from /auth/me.
 */
export function AuthProvider({ children }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState('loading');
  const [user, setUser] = useState(null);

  const signOutLocal = useCallback(async () => {
    await clearTokens();
    // The saved PIN belongs to this customer; the next person to sign in starts fresh.
    await clearBiometricPin();
    qc.clear();
    setUser(null);
    setStatus('signedOut');
  }, [qc]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const t = await getTokens().catch(() => null);
      if (!t) return alive && setStatus('signedOut');
      try {
        const { user: u } = await api('/auth/me');
        if (!alive) return;
        setUser(u);
        setStatus('signedIn');
      } catch (err) {
        if (!alive) return;
        // Offline at launch: stay signed in with what we know; screens show retry states.
        if (err.status === 0) setStatus('signedIn');
        else if (err.status === 401) signOutLocal();
        else setStatus('signedIn');
      }
    })();
    return () => {
      alive = false;
    };
  }, [signOutLocal]);

  useEffect(() => onApiEvent((e) => e.type === 'signedOut' && signOutLocal()), [signOutLocal]);

  /** Store a session from /auth/login, /auth/signup, /auth/2fa/verify or /auth/google. */
  const acceptSession = useCallback(async (res) => {
    if (res.tokens) await setTokens(res.tokens);
    if (res.deviceTrustToken) await setTrustToken(res.deviceTrustToken);
    setUser(res.user);
    setStatus('signedIn');
    return res.user;
  }, []);

  const signOut = useCallback(async () => {
    const t = await getTokens();
    try {
      await api('/auth/logout', { method: 'POST', body: { refreshToken: t?.refreshToken } });
    } catch {
      // Signing out works offline too; the server session expires on its own.
    }
    await signOutLocal();
  }, [signOutLocal]);

  const refreshUser = useCallback(async () => {
    const { user: u } = await api('/auth/me');
    setUser(u);
    return u;
  }, []);

  const value = useMemo(
    () => ({ status, user, setUser, acceptSession, signOut, refreshUser }),
    [status, user, acceptSession, signOut, refreshUser],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

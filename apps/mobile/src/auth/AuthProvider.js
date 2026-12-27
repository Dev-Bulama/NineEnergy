import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { api, onApiEvent } from '../api/client';
import { clearBiometricPin } from './biometricPin';
import { appLockEnabled, disableAppLock, LOCK_AFTER_MS, unlockWithBiometrics } from './appLock';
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
  // Fingerprint / Face ID lock over a signed-in app (Settings › Sign in with fingerprint).
  const [locked, setLocked] = useState(false);
  const awaySince = useRef(null);

  const signOutLocal = useCallback(async () => {
    await clearTokens();
    // The saved PIN belongs to this customer; the next person to sign in starts fresh.
    await clearBiometricPin();
    await disableAppLock();
    setLocked(false);
    qc.clear();
    setUser(null);
    setStatus('signedOut');
  }, [qc]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const t = await getTokens().catch(() => null);
      if (!t) return alive && setStatus('signedOut');
      // Decide before anything shows, so the app never flashes open behind the lock.
      if (await appLockEnabled()) setLocked(true);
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

  // Back after a while in the background: lock again.
  useEffect(() => {
    const sub = AppState.addEventListener('change', async (s) => {
      if (s === 'background') awaySince.current = Date.now();
      else if (s === 'active' && awaySince.current) {
        const away = Date.now() - awaySince.current;
        awaySince.current = null;
        if (status === 'signedIn' && away > LOCK_AFTER_MS && (await appLockEnabled()))
          setLocked(true);
      }
    });
    return () => sub.remove();
  }, [status]);

  const unlock = useCallback(async () => {
    const ok = await unlockWithBiometrics();
    if (ok) setLocked(false);
    return ok;
  }, []);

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
    () => ({ status, user, setUser, acceptSession, signOut, refreshUser, locked, unlock }),
    [status, user, acceptSession, signOut, refreshUser, locked, unlock],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

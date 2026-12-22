import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth, safeNext } from '../../lib/auth.jsx';
import { Spinner } from '../ui/index.js';

function FullPageSpinner() {
  return (
    <div className="grid min-h-dvh place-items-center bg-bg" role="status" aria-label="Loading">
      <Spinner className="h-8 w-8" />
    </div>
  );
}

/** Signed-in users only; others go to /login?next=… */
export function RequireAuth({ loginPath = '/login' }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <FullPageSpinner />;
  if (!user)
    return (
      <Navigate to={`${loginPath}?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />
    );
  return <Outlet />;
}

/** Signed-in AND verified (whatever Admin › Settings › Security requires). */
export function RequireVerified() {
  const { user } = useAuth();
  const loc = useLocation();
  if (user?.needsVerification)
    return <Navigate to={`/verify?next=${encodeURIComponent(loc.pathname)}`} replace />;
  return <Outlet />;
}

/**
 * Signed-out only (login/signup). Signed-in users go to ?next=, or /admin from the admin
 * sign-in, else /app — via /verify if their account isn't verified yet.
 */
export function GuestOnly() {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <FullPageSpinner />;
  if (user) {
    const fromAdmin = loc.pathname.startsWith('/admin');
    const target = safeNext(
      new URLSearchParams(loc.search).get('next'),
      fromAdmin ? '/admin' : '/app',
    );
    if (fromAdmin && !user.isStaff) return <Outlet />; // Login shows "no admin access"
    if (user.needsVerification && !fromAdmin) {
      return <Navigate to={`/verify?next=${encodeURIComponent(target)}`} replace />;
    }
    return <Navigate to={target} replace />;
  }
  return <Outlet />;
}

export { FullPageSpinner };

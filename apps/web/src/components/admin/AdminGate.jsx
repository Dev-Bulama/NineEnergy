import { Link, Outlet } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import { Card, Button, Skeleton } from '../ui/index.js';
import { TotpSetup } from '../../pages/app/Security.jsx';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';

export const useAdminMe = () =>
  useQuery({ queryKey: ['admin-me'], queryFn: () => api('/admin/me'), retry: false });

/** Has the signed-in staff member got any of these permissions? */
export function useCan() {
  const { user } = useAuth();
  const have = new Set(user?.permissions || []);
  return (...keys) => keys.some((k) => have.has(k));
}

/**
 * Wraps every /admin page. The server decides access (/admin/me): staff without 2FA enrol
 * here first; non-staff see "no access". Each page still checks its own permission.
 */
export default function AdminGate() {
  const qc = useQueryClient();
  const { refetch, logout } = useAuth();
  const q = useAdminMe();

  if (q.isPending) return <Skeleton className="mx-auto h-64 max-w-3xl" />;

  if (q.error?.code === 'MFA_ENROLLMENT_REQUIRED') {
    return (
      <Card className="mx-auto max-w-lg">
        <div className="mb-6 flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-full bg-primary/15 text-primary">
            <ShieldCheck className="h-5 w-5" aria-hidden />
          </span>
          <div>
            <h1 className="font-heading text-xl font-bold">Secure your admin account</h1>
            <p className="text-[15px] text-muted">
              Staff accounts need two-step verification before using the console.
            </p>
          </div>
        </div>
        <TotpSetup
          onDone={async () => {
            await refetch();
            qc.invalidateQueries({ queryKey: ['admin-me'] });
          }}
        />
      </Card>
    );
  }

  if (q.error) {
    return (
      <Card className="mx-auto max-w-lg text-center">
        <ShieldAlert className="mx-auto mb-4 h-10 w-10 text-danger" aria-hidden />
        <h1 className="font-heading text-xl font-bold">No admin access</h1>
        <p className="mt-2 text-muted">{q.error.message}</p>
        <div className="mt-6 flex justify-center gap-3">
          <Button as={Link} to="/app" variant="secondary">
            Go to my account
          </Button>
          <Button variant="ghost" onClick={logout}>
            Sign out
          </Button>
        </div>
      </Card>
    );
  }
  return <Outlet />;
}

/** Shown in place of a page the staff member has no permission for. */
export function NoPermission() {
  return (
    <Card className="mx-auto max-w-lg text-center">
      <ShieldAlert className="mx-auto mb-4 h-10 w-10 text-warning" aria-hidden />
      <h1 className="font-heading text-xl font-bold">You can’t open this page</h1>
      <p className="mt-2 text-muted">Ask a Super Admin if you need access.</p>
    </Card>
  );
}

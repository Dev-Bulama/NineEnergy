import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldAlert, ShieldCheck, LayoutDashboard, Zap } from 'lucide-react';
import { Card, Callout, Button, Badge, Skeleton } from '../../components/ui/index.js';
import { TotpSetup } from '../app/Security.jsx';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';

/**
 * Admin entry. Verifies staff access server-side (/admin/me). Staff without 2FA enrol here
 * before anything else. Stage 7 replaces the body with the dashboard from mockup 08.
 */
export default function AdminHome() {
  useDocumentMeta('Admin | The Nine Energy');
  const qc = useQueryClient();
  const { refetch, logout } = useAuth();
  const q = useQuery({ queryKey: ['admin-me'], queryFn: () => api('/admin/me'), retry: false });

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

  const u = q.data.user;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <LayoutDashboard className="h-7 w-7 text-primary" aria-hidden />
        <h1 className="font-heading text-3xl font-bold">Admin console</h1>
        {u.roles.map((r) => (
          <Badge key={r} tone="primary">
            {r.replace('_', ' ')}
          </Badge>
        ))}
      </div>
      <Callout>
        Signed in as {u.email} with {u.permissions.length} permissions. The operations dashboard,
        users, transactions and settings arrive in the next stages.
      </Callout>
      {u.permissions.includes('vtpass.manage') && (
        <Card as={Link} to="/admin/vtpass" interactive className="block max-w-md">
          <h2 className="flex items-center gap-2 font-heading text-xl font-semibold">
            <Zap className="h-5 w-5 text-primary" aria-hidden /> VTpass
          </h2>
          <p className="mt-1 text-[15px] text-muted">
            Balance, catalogue and pricing, imports and reconciliation.
          </p>
        </Card>
      )}
    </div>
  );
}

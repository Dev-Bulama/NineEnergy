import { Link, NavLink, Outlet } from 'react-router-dom';
import { Callout, Button } from '../../../components/ui/index.js';
import { cn } from '../../../lib/cn.js';

const TABS = [
  { to: '/admin/vtpass', end: true, label: 'Overview' },
  { to: '/admin/vtpass/catalogue', label: 'Catalogue & pricing' },
  { to: '/admin/vtpass/imports', label: 'Imports' },
  { to: '/admin/vtpass/reconciliation', label: 'Reconciliation' },
  { to: '/admin/vtpass/settings', label: 'Connection' },
];

export default function VtpassLayout() {
  return (
    <div className="space-y-6">
      <div>
        <Link to="/admin" className="text-sm text-muted hover:text-white">
          Admin console
        </Link>
        <h1 className="mt-1 font-heading text-3xl font-bold">VTpass</h1>
      </div>
      <nav
        aria-label="VTpass sections"
        className="relative -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0"
      >
        <ul className="flex min-w-max gap-2 border-b border-line pb-3">
          {TABS.map((t) => (
            <li key={t.to}>
              <NavLink
                to={t.to}
                end={t.end}
                className={({ isActive }) =>
                  cn(
                    'block rounded-full px-4 py-2 text-[15px] font-medium',
                    isActive ? 'bg-primary text-black' : 'text-white hover:bg-white/5',
                  )
                }
              >
                {t.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <Outlet />
    </div>
  );
}

/** Shared error state for admin queries (2FA enrolment, missing permission, not configured). */
export function AdminError({ error }) {
  if (!error) return null;
  if (error.code === 'MFA_ENROLLMENT_REQUIRED')
    return (
      <Callout tone="warning" title="Two-step verification required">
        <span className="block">Set up two-step verification to use the console.</span>
        <Button as={Link} to="/admin" size="sm" className="mt-3">
          Set it up
        </Button>
      </Callout>
    );
  if (error.code === 'PROVIDER_UNAVAILABLE')
    return (
      <Callout tone="warning" title="VTpass isn’t connected">
        <span className="block">Add your VTpass API keys to get started.</span>
        <Button as={Link} to="/admin/vtpass/settings" size="sm" className="mt-3">
          Connect VTpass
        </Button>
      </Callout>
    );
  return <Callout tone="danger">{error.message}</Callout>;
}

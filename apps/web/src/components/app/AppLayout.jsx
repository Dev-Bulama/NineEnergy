import { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Wallet,
  LogOut,
  ChevronDown,
  Shield,
  Zap,
  ReceiptText,
} from 'lucide-react';
import { useAuth } from '../../lib/auth.jsx';
import { cn } from '../../lib/cn.js';

const NAV = [
  { to: '/app', end: true, label: 'Dashboard', icon: LayoutDashboard },
  { to: '/app/services', label: 'Pay bills', icon: Zap },
  { to: '/app/transactions', label: 'Transactions', icon: ReceiptText },
  { to: '/app/wallet', label: 'Wallet', icon: Wallet },
];

/**
 * Signed-in shell. Stage 6 replaces this with the full dashboard layout from mockup 04
 * (sidebar, wallet strip, notifications); the routes stay the same.
 */
export default function AppLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const initials = `${user.firstName[0]}${user.lastName[0]}`.toUpperCase();
  return (
    <div className="min-h-dvh bg-bg">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-primary focus:px-4 focus:py-2 focus:text-black"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-30 border-b border-line bg-bg/90 backdrop-blur">
        <div className="mx-auto flex h-[72px] max-w-7xl items-center gap-3 px-4 sm:gap-6 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5" aria-label="The Nine Energy home">
            <img src="/brand/emblem.svg" alt="" className="h-10 w-10" />
            <span className="hidden font-heading text-base font-extrabold leading-4 sm:block">
              THE NINE
              <br />
              <span className="text-primary">ENERGY</span>
            </span>
          </Link>
          <nav aria-label="Account" className="flex items-center gap-1">
            {NAV.map(({ to, end, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-2 rounded-full px-2.5 py-2 font-heading text-[15px] font-medium min-[420px]:px-3 lg:px-4',
                    isActive ? 'bg-primary text-black' : 'text-white hover:bg-white/5',
                  )
                }
              >
                <Icon className="h-4 w-4" aria-hidden />
                <span className="sr-only lg:not-sr-only">{label}</span>
              </NavLink>
            ))}
            {user.isStaff && (
              <NavLink
                to="/admin"
                className="flex items-center gap-2 rounded-full px-2.5 py-2 font-heading text-[15px] font-medium text-white hover:bg-white/5 min-[420px]:px-3 lg:px-4"
              >
                <Shield className="h-4 w-4" aria-hidden />
                <span className="sr-only lg:not-sr-only">Admin</span>
              </NavLink>
            )}
          </nav>
          <div className="relative ml-auto">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={open}
              onClick={() => setOpen((o) => !o)}
              className="flex items-center gap-2 rounded-full border border-line py-1.5 pl-1.5 pr-3 hover:border-line-strong"
            >
              <span
                aria-hidden
                className="grid h-8 w-8 place-items-center rounded-full bg-primary font-heading text-sm font-bold text-black"
              >
                {initials}
              </span>
              <span className="sr-only">Account menu for </span>
              <span className="sr-only text-[15px] sm:not-sr-only">{user.firstName}</span>
              <ChevronDown className="h-4 w-4 text-muted" aria-hidden />
            </button>
            {open && (
              <div
                role="menu"
                className="absolute right-0 mt-2 w-56 rounded-input border border-line bg-surface-2 p-1.5 shadow-card"
              >
                <p className="truncate px-3 py-2 text-sm text-muted">{user.email}</p>
                <Link
                  role="menuitem"
                  to="/app/settings/security"
                  onClick={() => setOpen(false)}
                  className="block rounded-lg px-3 py-2 text-[15px] hover:bg-white/5"
                >
                  Security settings
                </Link>
                <button
                  role="menuitem"
                  type="button"
                  onClick={async () => {
                    await logout();
                    navigate('/login', { replace: true });
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[15px] text-danger hover:bg-white/5"
                >
                  <LogOut className="h-4 w-4" aria-hidden /> Sign out
                </button>
              </div>
            )}
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:py-10">
        <Outlet />
      </main>
    </div>
  );
}

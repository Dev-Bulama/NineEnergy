import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import ThemeToggle from '../ThemeToggle.jsx';
import { ChevronDown, Home, Menu, User, UserPlus, ArrowRight, LayoutDashboard } from 'lucide-react';
import { useAuth } from '../../lib/auth.jsx';
import BrandLogo from '../BrandLogo.jsx';
import { Button, Drawer } from '../ui/index.js';
import { cn } from '../../lib/cn.js';
import Icon from '../Icon.jsx';
import { useServicePages } from '../../lib/queries.js';
import { useComingSoon } from '../../lib/comingSoon.js';
import SoonBadge from './SoonBadge.jsx';

const LINKS = [
  { to: '/about', label: 'About Us' },
  { to: '/blog', label: 'Blog' },
  { to: '/faqs', label: 'FAQs' },
  { to: '/contact', label: 'Contact' },
];

function ServicesMenu({ services, active }) {
  const soon = useComingSoon();
  const [open, setOpen] = useState(false);
  const [more, setMore] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="true"
        aria-controls="services-menu"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'inline-flex items-center gap-1.5 rounded-full px-4 py-2.5 font-medium transition-colors hover:text-primary',
          active && 'text-primary',
        )}
      >
        Services{' '}
        <ChevronDown
          className={cn('h-4 w-4 transition-transform', open && 'rotate-180')}
          aria-hidden
        />
      </button>
      {open && (
        <div
          id="services-menu"
          className="absolute left-1/2 top-full z-40 mt-2 w-[520px] -translate-x-1/2 animate-pop-in rounded-card border border-line bg-surface-1 p-3 shadow-card"
        >
          <ul className="grid grid-cols-2 gap-1">
            {services
              .filter((s) => !soon(s.slug) || more)
              .map((s) => (
                <li key={s.slug}>
                  <Link
                    to={`/services/${s.slug}`}
                    onClick={() => setOpen(false)}
                    className="flex items-center gap-3 rounded-input px-3 py-2.5 hover:bg-white/5"
                  >
                    <Icon name={s.icon} className="h-5 w-5 shrink-0 text-primary" />
                    <span className="min-w-0 text-sm font-medium">{s.title}</span>
                    {soon(s.slug) && <SoonBadge className="ml-auto shrink-0" />}
                  </Link>
                </li>
              ))}
          </ul>
          {services.some((s) => soon(s.slug)) && (
            <button
              type="button"
              aria-expanded={more}
              onClick={() => setMore((v) => !v)}
              className="mt-1 flex w-full items-center gap-1.5 rounded-input px-3 py-2 text-sm font-medium text-muted hover:text-primary"
            >
              {more ? 'Show less' : 'More (coming soon)'}
              <ChevronDown
                className={cn('h-4 w-4 transition-transform', more && 'rotate-180')}
                aria-hidden
              />
            </button>
          )}
          <Link
            to="/services"
            onClick={() => setOpen(false)}
            className="mt-2 flex items-center justify-center gap-1.5 rounded-input border-t border-line px-3 pt-3 text-sm font-semibold text-primary hover:underline"
          >
            View all services <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        </div>
      )}
    </div>
  );
}

/** Public site header. `heroStyle` 'B' switches the active pill to flame red (alt landing). */
export default function Header({ heroStyle = 'A' }) {
  const [drawer, setDrawer] = useState(false);
  const { pathname } = useLocation();
  const { data: services = [] } = useServicePages();
  const soon = useComingSoon();
  const [drawerMore, setDrawerMore] = useState(false);
  const { user } = useAuth();
  const pill =
    heroStyle === 'B'
      ? 'bg-flame-deep text-snow shadow-[0_6px_20px_rgba(184,0,0,0.45)]'
      : 'bg-primary text-black shadow-glow-sm';

  useEffect(() => setDrawer(false), [pathname]);

  const navCls = ({ isActive }) =>
    cn(
      'inline-flex items-center gap-2 rounded-full px-4 py-2.5 font-medium transition-colors',
      isActive ? pill : 'hover:text-primary',
    );

  return (
    <header className="relative z-30 border-b border-white/5 bg-bg/80 backdrop-blur">
      <div className="mx-auto flex h-[76px] max-w-[1440px] items-center gap-4 px-4 sm:px-6 lg:h-[104px] lg:px-12 xl:px-20">
        <Link to="/" aria-label="The Nine Energy home" className="shrink-0">
          <BrandLogo />
        </Link>
        <span aria-hidden className="hidden h-12 w-px bg-primary/60 sm:block lg:ml-4" />

        <nav aria-label="Main" className="ml-4 hidden items-center gap-1 lg:flex">
          <NavLink to="/" end className={navCls}>
            {({ isActive }) => <>{isActive && <Home className="h-5 w-5" aria-hidden />} Home</>}
          </NavLink>
          <ServicesMenu services={services} active={pathname.startsWith('/services')} />
          {LINKS.map((l) => (
            <NavLink key={l.to} to={l.to} className={navCls}>
              {l.label}
            </NavLink>
          ))}
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-3">
          <ThemeToggle className="max-[359px]:hidden" />
          {user ? (
            <Button
              as={Link}
              to="/app"
              leftIcon={LayoutDashboard}
              aria-label="Dashboard"
              className="max-[399px]:px-3"
            >
              <span className="max-[399px]:sr-only">Dashboard</span>
            </Button>
          ) : (
            <>
              <Button
                as={Link}
                to="/login"
                variant="outline"
                leftIcon={User}
                aria-label="Login"
                className="border-primary/80 text-white max-[399px]:px-3 sm:px-6"
              >
                <span className="max-[399px]:sr-only">Login</span>
              </Button>
              <Button as={Link} to="/signup" leftIcon={UserPlus} className="hidden xl:inline-flex">
                Sign Up
              </Button>
            </>
          )}
          <button
            type="button"
            onClick={() => setDrawer(true)}
            aria-label="Open menu"
            aria-expanded={drawer}
            className="rounded-input p-2 text-primary lg:hidden"
          >
            <Menu className="h-8 w-8" aria-hidden />
          </button>
        </div>
      </div>

      <Drawer open={drawer} onClose={() => setDrawer(false)} title="Menu" side="right">
        <nav aria-label="Mobile" className="flex flex-col gap-1">
          <NavLink
            to="/"
            end
            className={({ isActive }) =>
              cn('rounded-input px-4 py-3 font-medium', isActive ? pill : 'hover:bg-white/5')
            }
          >
            Home
          </NavLink>
          <p className="mt-3 px-4 text-xs font-semibold uppercase tracking-wider text-muted">
            Services
          </p>
          {services
            .filter((s) => !soon(s.slug) || drawerMore)
            .map((s) => (
              <NavLink
                key={s.slug}
                to={`/services/${s.slug}`}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-3 rounded-input px-4 py-2.5',
                    isActive ? 'text-primary' : 'hover:bg-white/5',
                  )
                }
              >
                <Icon name={s.icon} className="h-5 w-5 shrink-0 text-primary" />
                <span className="flex min-w-0 flex-1 flex-col items-start gap-1">
                  {s.title}
                  {soon(s.slug) && <SoonBadge />}
                </span>
              </NavLink>
            ))}
          {services.some((s) => soon(s.slug)) && (
            <button
              type="button"
              aria-expanded={drawerMore}
              onClick={() => setDrawerMore((v) => !v)}
              className="flex w-full items-center gap-1.5 rounded-input px-4 py-2.5 text-sm font-medium text-muted hover:text-primary"
            >
              {drawerMore ? 'Show less' : 'More (coming soon)'}
              <ChevronDown
                className={cn('h-4 w-4 transition-transform', drawerMore && 'rotate-180')}
                aria-hidden
              />
            </button>
          )}
          <div className="my-3 h-px bg-line" />
          {LINKS.map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              className={({ isActive }) =>
                cn(
                  'rounded-input px-4 py-3 font-medium',
                  isActive ? 'text-primary' : 'hover:bg-white/5',
                )
              }
            >
              {l.label}
            </NavLink>
          ))}
          {!user && (
            <Button as={Link} to="/signup" fullWidth leftIcon={UserPlus} className="mt-4">
              Sign Up
            </Button>
          )}
        </nav>
      </Drawer>
    </header>
  );
}

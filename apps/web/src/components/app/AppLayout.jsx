import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  ShoppingCart,
  ReceiptText,
  Wallet,
  CalendarClock,
  Gift,
  Bell,
  Headphones,
  Settings,
  LogOut,
  ChevronDown,
  Shield,
  ShieldCheck,
  Menu,
  UserRound,
  UserCog,
  Users,
  ArrowLeftRight,
  Boxes,
  BarChart3,
  Megaphone,
  SlidersHorizontal,
  ScrollText,
  Home,
  Images,
  Newspaper,
  Flame,
  Layers,
  Star,
  MessagesSquare,
  MessageCircle,
  Landmark,
  BriefcaseBusiness,
  PackageOpen,
} from 'lucide-react';
import AdminSearch from '../admin/AdminSearch.jsx';
import { AnnouncementBar } from '../content/Banners.jsx';
import { useAuth } from '../../lib/auth.jsx';
import { useBootstrap } from '../../lib/queries.js';
import { cn } from '../../lib/cn.js';
import { Drawer, Badge, useToast } from '../ui/index.js';
import { useNotificationStream, useUnread } from '../../lib/notifications.js';
import { useStaffUnread, useWorkQueue } from '../../lib/staffMessages.js';
import ThemeToggle from '../ThemeToggle.jsx';

const NAV = [
  { to: '/app', end: true, label: 'Dashboard', icon: LayoutDashboard },
  { to: '/app/services', label: 'Buy utilities', icon: ShoppingCart },
  { to: '/app/transactions', label: 'Transactions', icon: ReceiptText },
  { to: '/app/wallet', label: 'Wallet', icon: Wallet },
  { to: '/app/withdraw', label: 'Withdraw earnings', icon: Landmark, feature: 'withdrawals' },
  { to: '/app/scheduled', label: 'Scheduled', icon: CalendarClock },
  { to: '/app/bulk', label: 'Bulk purchase', icon: Layers, resellers: true },
  { to: '/app/referrals', label: 'Refer & earn', icon: Gift },
  { to: '/app/gift-shop', label: 'Gift shop', icon: PackageOpen },
  { to: '/app/stars', label: 'Gold Stars', icon: Star, feature: 'goldStars' },
  { to: '/app/marketer', label: 'Marketer', icon: Megaphone },
  { to: '/app/review', label: 'Write a review', icon: Star },
  { to: '/app/notifications', label: 'Notifications', icon: Bell, badge: true },
  { to: '/app/support', label: 'Support', icon: Headphones },
  { to: '/app/settings', label: 'Settings', icon: Settings },
];

/** Admin console nav; each item shows only with one of its permissions. */
const ADMIN_NAV = [
  { to: '/admin', end: true, label: 'Dashboard', icon: LayoutDashboard, any: ['dashboard.view'] },
  {
    to: '/admin/admins',
    label: 'Admin management',
    icon: UserCog,
    any: ['roles.manage'],
  },
  {
    to: '/admin/transactions',
    label: 'Transactions',
    icon: ArrowLeftRight,
    any: ['transactions.read'],
  },
  { to: '/admin/users', label: 'Users', icon: Users, any: ['users.read'] },
  { to: '/admin/marketers', label: 'Marketers', icon: Megaphone, any: ['marketers.manage'] },
  {
    to: '/admin/chat-orders',
    label: 'Chat orders',
    icon: MessageCircle,
    any: ['transactions.read'],
  },
  { to: '/admin/wallet', label: 'Wallets', icon: Wallet, any: ['wallet.read'] },
  {
    to: '/admin/vtpass',
    label: 'Services & pricing',
    icon: Boxes,
    any: ['vtpass.manage', 'catalogue.manage', 'pricing.manage'],
  },
  { to: '/admin/reports', label: 'Reports', icon: BarChart3, any: ['reports.view'] },
  { to: '/admin/promotions', label: 'Promotions', icon: Gift, any: ['promotions.manage'] },
  {
    to: '/admin/gift-shop',
    label: 'Gift shop',
    icon: PackageOpen,
    any: ['giftshop.manage', 'vouchers.send', 'vouchers.approve'],
  },
  { to: '/admin/gas-oil', label: 'Gas & oil', icon: Flame, any: ['orders.manage'] },
  { to: '/admin/content', label: 'Content', icon: Images, any: ['content.manage'] },
  { to: '/admin/blog', label: 'Blog', icon: Newspaper, any: ['content.manage'] },
  {
    to: '/admin/careers',
    label: 'Career & Jobs',
    icon: BriefcaseBusiness,
    any: ['careers.applications', 'content.manage'],
  },
  { to: '/admin/support', label: 'Support', icon: Headphones, any: ['support.manage'] },
  {
    to: '/admin/messages',
    label: 'Messages',
    icon: MessagesSquare,
    staff: true,
    badge: 'messages',
  },
  {
    to: '/admin/notifications',
    label: 'Send notifications',
    icon: Megaphone,
    any: ['notifications.broadcast'],
  },
  {
    to: '/admin/settings',
    label: 'Settings',
    icon: SlidersHorizontal,
    any: ['settings.manage', 'integrations.manage', 'scripts.manage'],
  },
  { to: '/admin/system', label: 'Audit & system', icon: ScrollText, any: ['audit.read'] },
];

export const adminNavFor = (permissions = []) => {
  const have = new Set(permissions);
  return ADMIN_NAV.filter((n) => n.staff || n.any.some((p) => have.has(p)));
};

export function Avatar({ user, className }) {
  const [broken, setBroken] = useState(false);
  const initials = `${user.firstName[0] || ''}${user.lastName[0] || ''}`.toUpperCase();
  if (user.avatarUrl && !broken)
    return (
      <img
        src={user.avatarUrl}
        alt=""
        onError={() => setBroken(true)}
        className={cn('h-10 w-10 rounded-full object-cover', className)}
      />
    );
  return (
    <span
      aria-hidden
      className={cn(
        'grid h-10 w-10 place-items-center rounded-full bg-primary font-heading text-sm font-bold text-black',
        className,
      )}
    >
      {initials}
    </span>
  );
}

function NavItems({
  items,
  admin,
  unread,
  messages = 0,
  work = {},
  isStaff,
  onNavigate,
  onLogout,
}) {
  const item = ({ isActive }) =>
    cn(
      'flex items-center gap-3.5 rounded-input px-4 py-3 font-heading text-[16px] font-medium transition-colors',
      isActive ? 'bg-primary text-black' : 'text-white/90 hover:bg-white/5 hover:text-white',
    );
  return (
    <nav aria-label={admin ? 'Admin' : 'Account'}>
      <ul className="space-y-1">
        {items.map(({ to, end, label, icon: Icon, badge }) => {
          // Admin pages show how many items wait for this staff member there.
          const waiting = admin && !badge ? work[to] || 0 : 0;
          const n = badge === 'messages' ? messages : badge ? unread : waiting;
          return (
            <li key={to}>
              <NavLink to={to} end={end} className={item} onClick={onNavigate}>
                <Icon className="h-5 w-5 shrink-0" aria-hidden />
                <span className="flex-1">{label}</span>
                {n > 0 && (
                  <Badge tone="count" aria-label={waiting ? `${n} waiting` : `${n} unread`}>
                    {n > 99 ? '99+' : n}
                  </Badge>
                )}
              </NavLink>
            </li>
          );
        })}
        {admin ? (
          <li>
            <NavLink to="/app" end className={item} onClick={onNavigate}>
              <Home className="h-5 w-5 shrink-0" aria-hidden />
              <span className="flex-1">My account</span>
            </NavLink>
          </li>
        ) : (
          isStaff && (
            <li>
              <NavLink to="/admin" className={item} onClick={onNavigate}>
                <Shield className="h-5 w-5 shrink-0" aria-hidden />
                <span className="flex-1">Admin</span>
              </NavLink>
            </li>
          )
        )}
        <li>
          <button
            type="button"
            onClick={onLogout}
            className="flex w-full items-center gap-3.5 rounded-input px-4 py-3 text-left font-heading text-[16px] font-medium text-white/90 hover:bg-white/5"
          >
            <LogOut className="h-5 w-5 shrink-0" aria-hidden />
            Log out
          </button>
        </li>
      </ul>
    </nav>
  );
}

const Brand = () => (
  <Link to="/" className="flex items-center gap-2.5" aria-label="The Nine Energy home">
    <img src="/brand/emblem.svg" alt="" className="h-12 w-12" />
    <span className="font-heading text-lg font-extrabold leading-5">
      THE NINE
      <br />
      <span className="text-primary">ENERGY</span>
    </span>
  </Link>
);

/** Signed-in shell (mockup 04): sidebar on desktop, drawer below `lg`, live notification bell. */
export default function AppLayout({ variant = 'app' }) {
  const admin = variant === 'admin';
  const { user, logout } = useAuth();
  const bootstrap = useBootstrap();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const [menu, setMenu] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const menuRef = useRef(null);
  const qc = useQueryClient();
  const live = useNotificationStream((n) => {
    toast.info(n.title);
    // Something new for staff: refresh the sidebar counts straight away.
    if (n.category === 'staff') qc.invalidateQueries({ queryKey: ['admin', 'work-queue'] });
  });
  const unread = useUnread(live).data ?? 0;
  const messages = useStaffUnread(admin, live);
  const work = useWorkQueue(admin, live);

  useEffect(() => setMenu(false), [location.pathname]);
  useEffect(() => {
    if (!menu) return undefined;
    const close = (e) => {
      if (e.type === 'keydown' ? e.key === 'Escape' : !menuRef.current?.contains(e.target))
        setMenu(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [menu]);

  const signOut = async () => {
    await logout();
    navigate('/login', { replace: true });
  };
  // Staff see their staff identity (role, photo) only in the admin console. On the customer
  // side they look like any customer, so it's always clear which side is active.
  const asStaff = admin && user.isStaff;
  const roleLabel =
    (user.roles || [])
      .filter((r) => r !== 'customer')
      .map((r) => {
        const words = r.replace(/_/g, ' ');
        return words[0].toUpperCase() + words.slice(1);
      })
      .join(', ') || 'Staff';
  const tierLabel = asStaff ? roleLabel : 'Customer';
  // Staff on the customer side show their customer photo (initials if they haven't added one).
  const badgeUser = user.isStaff && !admin ? { ...user, avatarUrl: user.customerAvatarUrl } : user;
  const items = admin
    ? adminNavFor(user.permissions)
    : NAV.filter(
        (n) =>
          (!n.resellers || ['agent', 'reseller'].includes(user.pricingTier)) &&
          (!n.feature || bootstrap.data?.features?.[n.feature]),
      );

  return (
    <div className="min-h-dvh bg-bg lg:flex">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-primary focus:px-4 focus:py-2 focus:text-black"
      >
        Skip to content
      </a>
      <aside className="sticky top-0 hidden h-dvh w-[264px] shrink-0 flex-col gap-8 overflow-y-auto border-r border-line bg-surface-1/60 px-4 py-6 lg:flex">
        <div className="px-3">
          <Brand />
        </div>
        <NavItems
          items={items}
          admin={admin}
          unread={unread}
          messages={messages}
          work={work}
          isStaff={user.isStaff}
          onLogout={signOut}
        />
        {!admin && (
          <div className="mt-auto rounded-card border border-line bg-surface-1 p-5 text-center">
            <ShieldCheck className="mx-auto h-10 w-10 text-primary" aria-hidden />
            <p className="mt-3 font-heading font-semibold leading-snug">
              Your transactions are 100% secure
            </p>
            <span aria-hidden className="mx-auto mt-3 block h-1 w-16 rounded-full bg-primary" />
          </div>
        )}
      </aside>

      <div className="min-w-0 flex-1">
        {!admin && <AnnouncementBar />}
        <header className="sticky top-0 z-30 border-b border-line bg-bg/90 backdrop-blur">
          <div className="flex h-[72px] items-center gap-3 px-4 sm:px-6 lg:px-8">
            <button
              type="button"
              onClick={() => setDrawer(true)}
              className="grid h-11 w-11 place-items-center rounded-full hover:bg-white/5 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-6 w-6" aria-hidden />
            </button>
            <Link to={admin ? '/admin' : '/app'} className="lg:hidden" aria-label="Dashboard">
              <img src="/brand/emblem.svg" alt="" className="h-10 w-10" />
            </Link>
            {admin && <AdminSearch permissions={user.permissions} />}
            <div className="ml-auto flex items-center gap-1 sm:gap-3">
              <ThemeToggle />
              <Link
                to="/app/notifications"
                className="relative grid h-11 w-11 place-items-center rounded-full hover:bg-white/5"
                aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
              >
                <Bell className="h-6 w-6" aria-hidden />
                {unread > 0 && (
                  <span
                    aria-hidden
                    className="absolute right-1 top-1 grid h-5 min-w-5 place-items-center rounded-full bg-flame px-1 text-[11px] font-bold text-snow"
                  >
                    {unread > 99 ? '99+' : unread}
                  </span>
                )}
              </Link>
              <span aria-hidden className="hidden h-9 w-px bg-line sm:block" />
              <div className="relative" ref={menuRef}>
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={menu}
                  onClick={() => setMenu((o) => !o)}
                  className="flex items-center gap-3 rounded-full py-1 pl-1 pr-2 hover:bg-white/5"
                >
                  <span className="relative">
                    <Avatar user={badgeUser} />
                    {asStaff && (
                      <span
                        className="absolute -bottom-1 -right-1 grid h-5 w-5 place-items-center rounded-full border-2 border-bg bg-primary text-black"
                        title="Admin console"
                      >
                        <ShieldCheck className="h-3 w-3" aria-hidden />
                      </span>
                    )}
                  </span>
                  <span className="sr-only">Account menu for </span>
                  <span className="hidden text-left sm:block">
                    <span className="block font-heading text-[15px] font-semibold leading-tight">
                      {user.firstName} {user.lastName}
                    </span>
                    <span className="block text-xs text-muted" data-testid="account-role">
                      {tierLabel}
                    </span>
                  </span>
                  <ChevronDown className="h-4 w-4 text-muted" aria-hidden />
                </button>
                {menu && (
                  <div
                    role="menu"
                    className="absolute right-0 mt-2 w-60 rounded-input border border-line bg-surface-2 p-1.5 shadow-card"
                  >
                    <p className="truncate px-3 py-2 text-sm text-muted">{user.email}</p>
                    {[
                      ['/app/settings/profile', 'Profile', UserRound],
                      ['/app/settings/security', 'Security', ShieldCheck],
                    ].map(([to, label, Icon]) => (
                      <Link
                        key={to}
                        role="menuitem"
                        to={to}
                        className="flex items-center gap-2 rounded-lg px-3 py-2 text-[15px] hover:bg-white/5"
                      >
                        <Icon className="h-4 w-4 text-muted" aria-hidden /> {label}
                      </Link>
                    ))}
                    <button
                      role="menuitem"
                      type="button"
                      onClick={signOut}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[15px] text-danger hover:bg-white/5"
                    >
                      <LogOut className="h-4 w-4" aria-hidden /> Sign out
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>
        <main
          id="main"
          className={cn(
            'mx-auto px-4 py-6 sm:px-6 lg:px-8 lg:py-8',
            admin ? 'max-w-[1480px]' : 'max-w-[1240px]',
          )}
        >
          <Outlet />
        </main>
      </div>

      <Drawer open={drawer} onClose={() => setDrawer(false)} title="Menu">
        <NavItems
          items={items}
          admin={admin}
          unread={unread}
          messages={messages}
          work={work}
          isStaff={user.isStaff}
          onNavigate={() => setDrawer(false)}
          onLogout={signOut}
        />
      </Drawer>
    </div>
  );
}

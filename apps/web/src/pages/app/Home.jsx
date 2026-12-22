import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Wallet,
  ShoppingCart,
  CircleCheck,
  BarChart3,
  Eye,
  EyeOff,
  ArrowRight,
  CalendarDays,
  Headphones,
  BookOpen,
  Gift,
  LogIn,
  KeyRound,
  ShieldCheck,
} from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import {
  Card,
  Button,
  Callout,
  Skeleton,
  SectionTitle,
  ServiceTile,
  StatusBadge,
  StatCard,
  EmptyState,
} from '../../components/ui/index.js';
import { useAuth } from '../../lib/auth.jsx';
import InstallApp from '../../components/app/InstallApp.jsx';
import { api } from '../../lib/api.js';
import { useCatalogue, CATEGORY_ICONS } from '../../lib/purchases.js';
import { formatLagos, readHidden, writeHidden } from '../../lib/wallet.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';
import { HeroSlider, InlineSlot, Marquee, PopupFlyer } from '../../components/content/Banners.jsx';

export const useDashboard = () =>
  useQuery({ queryKey: ['dashboard'], queryFn: ({ signal }) => api('/dashboard', { signal }) });

const lagosNow = () =>
  new Date().toLocaleString('en-NG', {
    timeZone: 'Africa/Lagos',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

function WalletStrip({ d }) {
  const [hidden, setHidden] = useState(readHidden);
  const toggle = () => {
    writeHidden(!hidden);
    setHidden(!hidden);
  };
  const s = d?.stats;
  return (
    <Card
      padded={false}
      className="grid gap-6 p-5 md:p-6 2xl:grid-cols-[1.25fr_2fr] 2xl:items-center"
    >
      <div className="flex items-center gap-5 rounded-card bg-surface-2/60 p-4 2xl:p-5">
        <Wallet className="h-14 w-14 shrink-0 text-primary" strokeWidth={2.2} aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-[17px] text-white/90">Wallet balance</p>
          <div className="flex flex-wrap items-center gap-2">
            {d ? (
              <p
                className="font-heading text-[32px] font-bold leading-tight tabular-nums sm:text-[38px]"
                data-testid="dashboard-balance"
              >
                {hidden ? '₦ ••••••' : formatNaira(d.balance)}
              </p>
            ) : (
              <Skeleton className="h-11 w-52" />
            )}
            <button
              type="button"
              onClick={toggle}
              aria-pressed={hidden}
              aria-label={hidden ? 'Show balance' : 'Hide balance'}
              className="rounded-full p-2 text-muted hover:bg-white/10 hover:text-white"
            >
              {hidden ? (
                <Eye className="h-5 w-5" aria-hidden />
              ) : (
                <EyeOff className="h-5 w-5" aria-hidden />
              )}
            </button>
          </div>
          <Button as={Link} to="/app/wallet?fund=1" size="sm" variant="outline" className="mt-2">
            Fund wallet <ArrowRight className="h-4 w-4" aria-hidden />
          </Button>
        </div>
      </div>
      <ul className="grid gap-5 sm:grid-cols-3 sm:divide-x sm:divide-line" aria-label="Your stats">
        {[
          {
            icon: ShoppingCart,
            label: 'Total transactions',
            value: s ? s.totalTransactions.toLocaleString('en-NG') : null,
            delta: s?.trend ?? undefined,
          },
          {
            icon: CircleCheck,
            label: 'Success rate',
            value: s ? (s.successRate == null ? '—' : `${s.successRate}%`) : null,
          },
          {
            icon: BarChart3,
            label: 'Total spent',
            value: s ? (hidden ? '₦ ••••' : formatNaira(s.totalSpent)) : null,
          },
        ].map(({ icon, label, value, delta }) => (
          <li key={label} className="sm:px-5 first:sm:pl-0">
            {value == null ? (
              <Skeleton className="h-16" />
            ) : (
              <StatCard bare icon={icon} label={label} value={value} delta={delta} />
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function RecentTransactions({ d, icons }) {
  return (
    <Card padded={false} className="p-5 md:p-6">
      <SectionTitle
        action={
          <Link
            to="/app/transactions"
            className="inline-flex items-center gap-1.5 font-semibold text-primary underline-offset-4 hover:underline"
          >
            View all <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        }
      >
        Recent transactions
      </SectionTitle>
      {!d && <Skeleton className="h-48" />}
      {d && d.recent.length === 0 && (
        <EmptyState
          title="No purchases yet"
          description="Your airtime, data, electricity and TV payments will show here."
          action={
            <Button as={Link} to="/app/services" size="sm">
              Buy something
            </Button>
          }
        />
      )}
      {d && d.recent.length > 0 && (
        <>
          <table className="hidden w-full text-left text-[15px] md:table">
            <caption className="sr-only">Your five most recent transactions</caption>
            <thead>
              <tr className="border-b border-line text-sm text-white/80">
                <th scope="col" className="py-2.5 font-medium">
                  Date &amp; time
                </th>
                <th scope="col" className="py-2.5 font-medium">
                  Service
                </th>
                <th scope="col" className="py-2.5 text-right font-medium">
                  Amount
                </th>
                <th scope="col" className="py-2.5 pl-4 text-right font-medium">
                  Status
                </th>
              </tr>
            </thead>
            <tbody>
              {d.recent.map((t) => {
                const Icon = icons[t.service.category] || CATEGORY_ICONS.grid;
                return (
                  <tr key={t.reference} className="border-b border-line/60 last:border-0">
                    <td className="py-3 text-white/85">{formatLagos(t.createdAt)}</td>
                    <td className="py-3">
                      <Link
                        to={`/app/transactions/${t.reference}`}
                        className="flex items-center gap-2.5 hover:text-primary"
                      >
                        <Icon className="h-5 w-5 shrink-0 text-primary" aria-hidden />
                        <span className="truncate">{t.service.shortName}</span>
                      </Link>
                    </td>
                    <td className="py-3 text-right font-semibold tabular-nums">
                      {formatNaira(t.total)}
                    </td>
                    <td className="py-3 pl-4 text-right">
                      <StatusBadge status={t.status} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <ul className="divide-y divide-line/60 md:hidden">
            {d.recent.map((t) => {
              const Icon = icons[t.service.category] || CATEGORY_ICONS.grid;
              return (
                <li key={t.reference}>
                  <Link
                    to={`/app/transactions/${t.reference}`}
                    className="flex items-center gap-3 py-3"
                  >
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface-3">
                      <Icon className="h-5 w-5 text-primary" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{t.service.shortName}</span>
                      <span className="block text-xs text-muted">{formatLagos(t.createdAt)}</span>
                    </span>
                    <span className="text-right">
                      <span className="block font-semibold tabular-nums">
                        {formatNaira(t.total)}
                      </span>
                      <StatusBadge status={t.status} />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Card>
  );
}

/** Default promo panel, shown when no dashboard slide is live (Admin → Content). */
function PromoPanel() {
  return (
    <section
      aria-labelledby="promo-h"
      className="relative flex min-h-[260px] overflow-hidden rounded-card border border-primary/40 bg-[radial-gradient(120%_120%_at_0%_100%,rgba(251,188,4,0.28),transparent_55%),linear-gradient(135deg,#1a1405,#050505_60%)] p-6 md:p-7"
    >
      <picture>
        <source srcSet="/img/promo-bulb.webp" type="image/webp" />
        <img
          src="/img/promo-bulb.jpg"
          alt=""
          className="pointer-events-none absolute bottom-0 right-0 h-full max-h-[300px] w-auto object-contain opacity-95"
          loading="lazy"
        />
      </picture>
      <div className="relative z-10 flex max-w-[62%] flex-col">
        <h2
          id="promo-h"
          className="font-heading text-[28px] font-extrabold leading-tight md:text-[32px]"
        >
          Top up more,
          <br />
          <span className="italic text-primary">save more!</span>
        </h2>
        <p className="mt-3 text-[16px] text-white/90">
          Earn cashback on every purchase and bonuses when friends join.
        </p>
        <Button as={Link} to="/app/referrals" className="mt-auto self-start" size="md">
          Learn more <ArrowRight className="h-4 w-4" aria-hidden />
        </Button>
      </div>
    </section>
  );
}

function HelpStrip() {
  const items = [
    { to: '/app/support', icon: Headphones, title: 'Need help?', text: 'Contact support' },
    { to: '/faqs', icon: BookOpen, title: 'How it works', text: 'Learn more' },
    { to: '/app/referrals', icon: Gift, title: 'Refer a friend', text: 'Get rewards' },
  ];
  return (
    <div className="grid gap-4 xl:grid-cols-[2.3fr_1fr]">
      <Card
        padded={false}
        className="grid divide-y divide-line sm:grid-cols-3 sm:divide-x sm:divide-y-0"
      >
        {items.map(({ to, icon: Icon, title, text }) => (
          <Link key={title} to={to} className="flex items-center gap-4 p-5 hover:bg-white/[0.03]">
            <Icon className="h-10 w-10 shrink-0 text-primary" aria-hidden />
            <span>
              <span className="block font-heading font-semibold">{title}</span>
              <span className="block text-sm text-white/80">{text}</span>
            </span>
          </Link>
        ))}
      </Card>
      <Link
        to="/app/services"
        className="flex items-center gap-4 rounded-card bg-primary p-5 font-heading font-semibold leading-snug text-black hover:bg-primary/90"
      >
        <LogIn className="h-9 w-9 shrink-0" aria-hidden />A better, smarter way to pay for utilities
      </Link>
    </div>
  );
}

function SetupTasks({ user }) {
  const tasks = [
    !user.hasPin && {
      icon: KeyRound,
      text: 'Set your transaction PIN to start buying.',
      to: '/app/settings/security#pin',
      cta: 'Set PIN',
    },
    user.twoFactorMethod === 'none' && {
      icon: ShieldCheck,
      text: 'Turn on two-step verification to protect your wallet.',
      to: '/app/settings/security#two-factor',
      cta: 'Turn on',
    },
  ].filter(Boolean);
  if (!tasks.length) return null;
  return (
    <ul className="grid gap-3 md:grid-cols-2" aria-label="Finish setting up">
      {tasks.map(({ icon: Icon, text, to, cta }) => (
        <li key={to}>
          <Card padded={false} className="flex items-center gap-3 p-4">
            <Icon className="h-6 w-6 shrink-0 text-primary" aria-hidden />
            <p className="flex-1 text-[15px]">{text}</p>
            <Button as={Link} to={to} size="sm" variant="secondary">
              {cta}
            </Button>
          </Card>
        </li>
      ))}
    </ul>
  );
}

/** Signed-in home (mockup 04). */
export default function Home() {
  useDocumentMeta('Dashboard | The Nine Energy');
  const { user } = useAuth();
  const q = useDashboard();
  const cat = useCatalogue();
  const d = q.data;
  const icons = Object.fromEntries(
    (cat.data?.categories || []).map((c) => [
      c.slug,
      CATEGORY_ICONS[c.icon] || CATEGORY_ICONS.grid,
    ]),
  );
  const limit = d?.limits;
  return (
    <div className="space-y-6 lg:space-y-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-heading text-3xl font-bold md:text-[38px]">
            Welcome, {user.firstName} <span aria-hidden>👋</span>
          </h1>
          <p className="mt-1 text-[17px] text-white/85">Powering your world, anytime!</p>
        </div>
        <p className="flex items-center gap-2.5 rounded-input border border-line px-4 py-2.5 text-[15px]">
          <CalendarDays className="h-5 w-5 text-white/85" aria-hidden />
          {lagosNow()}
        </p>
      </div>
      <PopupFlyer />
      <Marquee />
      <SetupTasks user={user} />
      <InstallApp />
      {q.isError && (
        <Callout tone="danger">We couldn’t load your dashboard. Refresh to try again.</Callout>
      )}
      <WalletStrip d={d} />
      {limit?.dailyLimit && limit.spentToday > limit.dailyLimit * 0.8 && (
        <Callout tone="warning">
          You’ve used {formatNaira(limit.spentToday)} of your {limit.label} daily limit of{' '}
          {formatNaira(limit.dailyLimit)}.{' '}
          <Link to="/app/settings/verification" className="font-semibold underline">
            Raise your limit
          </Link>
        </Callout>
      )}

      <section aria-labelledby="services-h">
        <SectionTitle
          action={
            <Link
              to="/app/services"
              className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline"
            >
              See all <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          }
        >
          <span id="services-h">Our services</span>
        </SectionTitle>
        {cat.isPending ? (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-6">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-40" />
            ))}
          </div>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-6">
            {(cat.data?.categories || []).slice(0, 6).map((c) => (
              <li key={c.slug} className="flex">
                <ServiceTile
                  as={Link}
                  to={`/app/buy/${c.slug}`}
                  icon={CATEGORY_ICONS[c.icon] || CATEGORY_ICONS.grid}
                  title={c.name}
                  className="w-full"
                />
              </li>
            ))}
          </ul>
        )}
      </section>
      <InlineSlot slot="dashboard_services" />

      <div className="grid gap-6 xl:grid-cols-[1.45fr_1fr]">
        <RecentTransactions d={d} icons={icons} />
        <HeroSlider
          placement="dashboard"
          label="Offers"
          fallback={<PromoPanel />}
          className="min-h-[260px]"
        />
      </div>
      <HelpStrip />
    </div>
  );
}

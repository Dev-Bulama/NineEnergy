import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ShoppingCart,
  BarChart3,
  Eye,
  EyeOff,
  ArrowRight,
  ChevronRight,
  Copy,
  Check,
  History,
  IdCard,
  Landmark,
  MoreHorizontal,
  Plus,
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
  StatusBadge,
  EmptyState,
} from '../../components/ui/index.js';
import { useAuth } from '../../lib/auth.jsx';
import InstallApp from '../../components/app/InstallApp.jsx';
import { api } from '../../lib/api.js';
import { useCatalogue, CATEGORY_ICONS } from '../../lib/purchases.js';
import { useBootstrap } from '../../lib/queries.js';
import { StarRow } from './Stars.jsx';
import { formatLagos, readHidden, writeHidden, useWallet } from '../../lib/wallet.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';
import { HeroSlider, InlineSlot, Marquee, PopupFlyer } from '../../components/content/Banners.jsx';

export const useDashboard = () =>
  useQuery({ queryKey: ['dashboard'], queryFn: ({ signal }) => api('/dashboard', { signal }) });

const lagosHour = () =>
  Number(
    new Date().toLocaleString('en-GB', {
      timeZone: 'Africa/Lagos',
      hour: '2-digit',
      hour12: false,
    }),
  ) % 24;

export const greetingFor = (hour) =>
  hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

/** The customer's ID, to quote to support. */
function CustomerId({ id }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(id);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked: the ID is still selectable */
    }
  };
  return (
    <p className="flex items-center gap-2 rounded-full border border-line bg-surface-1 py-1 pl-4 pr-1 text-sm">
      <IdCard className="h-4 w-4 text-primary" aria-hidden />
      <span className="text-muted">Customer ID</span>
      <span className="select-all font-mono font-semibold" data-testid="customer-id">
        {id}
      </span>
      <button
        type="button"
        onClick={copy}
        className="grid h-9 w-9 place-items-center rounded-full hover:bg-white/10"
        aria-label={copied ? 'Customer ID copied' : 'Copy customer ID'}
      >
        {copied ? (
          <Check className="h-4 w-4" aria-hidden />
        ) : (
          <Copy className="h-4 w-4" aria-hidden />
        )}
      </button>
    </p>
  );
}

/** Bank name, number and a copy button for the user's transfer account (when it exists). */
function TransferAccount({ wallet }) {
  const [copied, setCopied] = useState(false);
  const va = wallet?.virtualAccount;
  if (!wallet?.virtualAccountsEnabled) return null;
  if (!va)
    return (
      <Link
        to="/app/wallet"
        className="flex items-center gap-3 rounded-2xl bg-black/10 p-3 font-semibold hover:bg-black/15"
      >
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-black/15">
          <Landmark className="h-5 w-5" aria-hidden />
        </span>
        <span className="flex-1">Get your own account number for transfers</span>
        <ChevronRight className="h-5 w-5 shrink-0" aria-hidden />
      </Link>
    );
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(va.accountNumber);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked: the number is still selectable */
    }
  };
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-black/10 p-3">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-black/15">
        <Landmark className="h-5 w-5" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-sm font-medium">
          <span className="truncate">{va.bankName}</span>
          <span
            data-theme="dark"
            className="shrink-0 rounded-full bg-black px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-primary"
          >
            Instant
          </span>
        </p>
        <p
          className="select-all font-heading text-xl font-bold tracking-wider sm:text-2xl"
          aria-label={`Account number ${va.accountNumber.split('').join(' ')}`}
        >
          {va.accountNumber}
        </p>
      </div>
      <button
        type="button"
        onClick={copy}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-black/25 px-3.5 py-2 text-sm font-semibold hover:bg-black/10"
      >
        {copied ? (
          <Check className="h-4 w-4" aria-hidden />
        ) : (
          <Copy className="h-4 w-4" aria-hidden />
        )}
        {copied ? 'Copied' : 'Copy'}
        <span className="sr-only"> account number</span>
      </button>
    </div>
  );
}

/** Balance, funding and the transfer account in one card at the top (mobile-first). */
function BalanceCard({ d }) {
  const [hidden, setHidden] = useState(readHidden);
  const wallet = useWallet();
  const toggle = () => {
    writeHidden(!hidden);
    setHidden(!hidden);
  };
  const s = d?.stats;
  const tiles = [
    {
      to: '/app/transactions',
      icon: ShoppingCart,
      label: 'Transactions',
      value: s ? s.totalTransactions.toLocaleString('en-NG') : null,
    },
    {
      to: '/app/transactions',
      icon: BarChart3,
      label: 'Total spent',
      value: s ? (hidden ? '₦ ••••' : formatNaira(s.totalSpent)) : null,
    },
  ];
  return (
    <section
      aria-label="Your wallet"
      className="relative overflow-hidden rounded-[28px] bg-[linear-gradient(135deg,#FFD84D_0%,#FBBC04_45%,#E39B00_100%)] p-4 text-black shadow-glow sm:p-6"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-white/20 blur-2xl"
      />
      <div className="relative flex items-center justify-between gap-3">
        <p className="flex items-center gap-1 text-[17px] font-semibold">
          Wallet balance
          <button
            type="button"
            onClick={toggle}
            aria-pressed={hidden}
            aria-label={hidden ? 'Show balance' : 'Hide balance'}
            className="rounded-full p-2 hover:bg-black/10"
          >
            {hidden ? (
              <Eye className="h-5 w-5" aria-hidden />
            ) : (
              <EyeOff className="h-5 w-5" aria-hidden />
            )}
          </button>
        </p>
        <Link
          to="/app/wallet"
          className="inline-flex items-center gap-1.5 rounded-full border border-black/25 px-3.5 py-1.5 text-sm font-semibold hover:bg-black/10"
        >
          <History className="h-4 w-4" aria-hidden /> History
          <ChevronRight className="h-4 w-4" aria-hidden />
        </Link>
      </div>
      <div className="relative mt-1 flex flex-wrap items-center justify-between gap-3">
        {d ? (
          <p
            className="font-heading text-[34px] font-extrabold leading-tight tabular-nums sm:text-[42px]"
            data-testid="dashboard-balance"
          >
            {hidden ? '₦ ••••••' : formatNaira(d.balance)}
          </p>
        ) : (
          <Skeleton className="h-11 w-48 bg-black/10" />
        )}
        <Link
          to="/app/wallet?fund=1"
          data-theme="dark"
          className="inline-flex min-h-[48px] items-center gap-2 rounded-full bg-black px-5 font-heading font-semibold text-primary shadow-lg hover:bg-black/85"
        >
          <Plus className="h-5 w-5" aria-hidden /> Fund wallet
        </Link>
      </div>
      <div className="relative mt-4 space-y-3">
        <TransferAccount wallet={wallet.data} />
        <ul className="hidden grid-cols-2 gap-3 sm:grid" aria-label="Your stats">
          {tiles.map(({ to, icon: Icon, label, value }) => (
            <li key={label}>
              <Link
                to={to}
                className="flex items-center gap-2.5 rounded-2xl bg-black/10 p-3 hover:bg-black/15"
              >
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-black/15">
                  <Icon className="h-[18px] w-[18px]" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium">{label}</span>
                  {value == null ? (
                    <Skeleton className="mt-1 h-5 w-16 bg-black/10" />
                  ) : (
                    <span className="block truncate font-heading font-bold tabular-nums">
                      {value}
                    </span>
                  )}
                </span>
                <ChevronRight className="hidden h-4 w-4 shrink-0 sm:block" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Up to seven services plus "More", reachable without scrolling. */
function QuickActions({ cat }) {
  const cats = (cat.data?.categories || []).slice(0, 7);
  const tile =
    'flex h-full flex-col items-center justify-center gap-2 rounded-2xl border border-line bg-surface-1 px-1.5 py-3.5 text-center transition-colors hover:border-primary/60 sm:py-4';
  const bubble = 'grid h-12 w-12 place-items-center rounded-full bg-primary/15 text-primary';
  return (
    <section aria-labelledby="services-h">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id="services-h" className="font-heading text-xl font-bold sm:text-[22px]">
          Quick actions
        </h2>
        <Link
          to="/app/services"
          className="inline-flex items-center gap-1 text-[15px] font-semibold text-primary hover:underline"
        >
          View all <ChevronRight className="h-4 w-4" aria-hidden />
        </Link>
      </div>
      {cat.isPending ? (
        <div className="grid grid-cols-4 gap-2.5 sm:gap-3">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-[98px]" />
          ))}
        </div>
      ) : (
        <ul className="grid grid-cols-4 gap-2.5 sm:gap-3">
          {cats.map((c) => {
            const Icon = CATEGORY_ICONS[c.icon] || CATEGORY_ICONS.grid;
            return (
              <li key={c.slug}>
                <Link to={`/app/buy/${c.slug}`} className={tile}>
                  <span className={bubble}>
                    <Icon className="h-6 w-6" aria-hidden />
                  </span>
                  <span className="line-clamp-2 text-[13px] font-medium leading-tight sm:text-sm">
                    {c.name}
                  </span>
                </Link>
              </li>
            );
          })}
          <li>
            <Link to="/app/services" className={tile}>
              <span className={bubble}>
                <MoreHorizontal className="h-6 w-6" aria-hidden />
              </span>
              <span className="text-[13px] font-medium leading-tight sm:text-sm">More</span>
            </Link>
          </li>
        </ul>
      )}
    </section>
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
      data-theme="dark"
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
          Earn gift points on every purchase and bonuses when friends join.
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

/** Gold Stars progress at a glance; links to the Gold Stars page. Only while it's running. */
function GoldStarsCard() {
  const q = useQuery({ queryKey: ['stars'], queryFn: ({ signal }) => api('/stars', { signal }) });
  const d = q.data;
  if (!d?.enabled) return null;
  const left = 15 - d.steps;
  const line =
    left === 0
      ? d.canEnter
        ? 'All five gold! Post your entry in the draw.'
        : 'All five gold! Kept for the next draw.'
      : `${d.steps} of 15 · ${left} more ${formatNaira(d.minFunding)}+ top-up${left === 1 ? '' : 's'} to the draw`;
  return (
    <Link
      to="/app/stars"
      data-testid="home-gold-stars"
      className={`flex items-center gap-4 rounded-card border bg-surface-1 bg-card-sheen p-5 shadow-card hover:bg-white/[0.03] ${
        left === 0 ? 'border-primary' : 'border-line'
      }`}
    >
      <div className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-6">
        <p className="font-heading text-lg font-semibold">Gold Stars</p>
        <div className="my-2 sm:my-0">
          <StarRow stars={d.stars} compact />
        </div>
        <p className="text-[15px] text-white/80 sm:flex-1">{line}</p>
      </div>
      <ChevronRight className="h-6 w-6 shrink-0 text-white/60" aria-hidden />
    </Link>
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
  const boot = useBootstrap();
  return (
    <div className="space-y-5 lg:space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div>
          <p className="text-[15px] text-white/75">{greetingFor(lagosHour())},</p>
          <h1 className="font-heading text-2xl font-bold md:text-[32px]">
            Welcome, {user.firstName} <span aria-hidden>👋</span>
          </h1>
        </div>
        {user.customerId && <CustomerId id={user.customerId} />}
      </div>
      {q.isError && (
        <Callout tone="danger">We couldn’t load your dashboard. Refresh to try again.</Callout>
      )}
      <div className="grid gap-6 lg:grid-cols-[1.05fr_1fr] lg:items-start">
        <BalanceCard d={d} />
        <QuickActions cat={cat} />
      </div>
      {boot.data?.features?.goldStars && <GoldStarsCard />}
      {limit?.dailyLimit && limit.spentToday > limit.dailyLimit * 0.8 && (
        <Callout tone="warning">
          You’ve used {formatNaira(limit.spentToday)} of today’s limit of{' '}
          {formatNaira(limit.dailyLimit)}. It resets at midnight.
        </Callout>
      )}
      <PopupFlyer />
      <Marquee />
      <SetupTasks user={user} />
      <InstallApp />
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

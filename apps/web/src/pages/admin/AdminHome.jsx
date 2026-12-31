import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Coins,
  Users,
  ArrowLeftRight,
  Wallet,
  CircleCheck,
  TrendingUp,
  BarChart3,
  PieChart,
  Zap,
  Tag,
  Settings2,
  FileBarChart,
  Bell,
  RefreshCw,
  AlertTriangle,
  ArrowRight,
  Landmark,
  CreditCard,
  ExternalLink,
} from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import {
  Card,
  StatCard,
  StatusBadge,
  Skeleton,
  Callout,
  Button,
  EmptyState,
} from '../../components/ui/index.js';
import { GroupedBars, Donut, categoryColor, compactNaira } from '../../components/admin/charts.jsx';
import DateRange, { presetRange, describeRange } from '../../components/admin/DateRange.jsx';
import { useCan } from '../../components/admin/AdminGate.jsx';
import { CATEGORY_ICONS } from '../../lib/purchases.js';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { formatLagos } from '../../lib/wallet.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';
import { cn } from '../../lib/cn.js';

const ALERTS = [
  [
    'stuckTransactions',
    'Orders pending over 10 minutes',
    '/admin/transactions?status=pending',
    ['transactions.read'],
  ],
  [
    'needsReview',
    'Orders flagged for review',
    '/admin/transactions?review=1',
    ['transactions.read'],
  ],
  [
    'refundRequests',
    'Refunds awaiting approval',
    '/admin/vtpass/reconciliation',
    ['refunds.approve', 'vtpass.manage'],
  ],
  [
    'walletAdjustments',
    'Wallet adjustments awaiting approval',
    '/admin/wallet?tab=adjustments',
    ['wallet.read'],
  ],
  ['fundingsInReview', 'Fundings held for review', '/admin/wallet?tab=fundings', ['wallet.read']],
  ['tickets', 'Tickets waiting for support', '/admin/support', ['support.manage']],
  ['deletionRequests', 'Account deletion requests', '/admin/users/deletions', ['users.write']],
  [
    'failedToday',
    'Failed or reversed orders (24h)',
    '/admin/transactions?status=failed',
    ['transactions.read'],
  ],
];

const QUICK = [
  ['Manage users', Users, '/admin/users', ['users.read']],
  ['View transactions', ArrowLeftRight, '/admin/transactions', ['transactions.read']],
  ['Update prices', Tag, '/admin/vtpass/catalogue', ['pricing.manage', 'catalogue.manage']],
  ['Manage services', Settings2, '/admin/vtpass/catalogue', ['catalogue.manage']],
  ['Generate report', FileBarChart, '/admin/reports', ['reports.view']],
  ['Send notification', Bell, '/admin/notifications', ['notifications.broadcast']],
];

/** Admin dashboard (mockup 08). */
export default function AdminHome() {
  useDocumentMeta('Admin dashboard | The Nine Energy');
  const { user } = useAuth();
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const preset = params.get('range') || 'month';
  const range =
    params.get('from') && params.get('to')
      ? { from: params.get('from'), to: params.get('to') }
      : presetRange(preset);
  const q = useQuery({
    queryKey: ['admin-dashboard', range],
    queryFn: ({ signal }) => api(`/admin/dashboard?from=${range.from}&to=${range.to}`, { signal }),
    enabled: can('dashboard.view'),
    placeholderData: (prev) => prev,
  });
  const d = q.data;

  if (!can('dashboard.view'))
    return (
      <div className="space-y-6">
        <h1 className="font-heading text-3xl font-bold">Welcome back, {user.firstName}</h1>
        <QuickActions can={can} />
        <QuickLinks can={can} />
      </div>
    );

  const prevLabel = d
    ? `Previous ${d.period.days} day${d.period.days > 1 ? 's' : ''}`
    : 'Previous period';
  const kpis = d && [
    {
      icon: Users,
      label: 'Total users',
      value: d.stats.users.value.toLocaleString('en-NG'),
      s: d.stats.users,
    },
    {
      icon: ArrowLeftRight,
      label: 'Total transactions',
      value: d.stats.transactions.value.toLocaleString('en-NG'),
      s: d.stats.transactions,
    },
    {
      icon: Wallet,
      label: 'Total revenue',
      value: formatNaira(d.stats.revenue.value),
      s: d.stats.revenue,
    },
    {
      icon: TrendingUp,
      label: 'Profit',
      value: formatNaira(d.stats.profit.value),
      s: d.stats.profit,
    },
    {
      icon: CircleCheck,
      label: 'Success rate',
      value: d.stats.successRate.value == null ? '—' : `${d.stats.successRate.value}%`,
      s: d.stats.successRate,
      unit: ' pts',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="relative flex flex-wrap items-start justify-between gap-4">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-10 right-0 h-28 w-[38rem] max-w-full rotate-[-6deg] rounded-full bg-gradient-to-r from-transparent via-primary/20 to-flame/25 blur-2xl"
        />
        <div className="relative">
          <h1 className="font-heading text-3xl font-bold md:text-[34px]">
            Welcome back, {user.firstName} <span aria-hidden>👋</span>
          </h1>
          <p className="mt-1 text-white/85">Here’s what’s happening with The Nine Energy.</p>
        </div>
        <div className="relative">
          <DateRange
            key={`${range.from}-${range.to}`}
            value={range}
            preset={params.get('from') ? 'custom' : preset}
            onChange={(r, key) =>
              setParams(key === 'custom' ? { from: r.from, to: r.to } : { range: key }, {
                replace: true,
              })
            }
          />
        </div>
      </div>

      {q.isError && <Callout tone="danger">{q.error.message}</Callout>}

      <ul
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5"
        aria-label={`Key figures, ${d ? describeRange(d.period) : ''}`}
      >
        {(kpis || Array.from({ length: 5 })).map((k, i) => (
          <li key={k?.label || i}>
            {k ? (
              <StatCard
                className="h-full"
                icon={k.icon}
                label={k.label}
                value={k.value}
                delta={k.s.change ?? undefined}
                deltaUnit={k.unit}
                trend={k.s.trend}
                sparkColor={k.s.change != null && k.s.change < 0 ? 'flame' : 'primary'}
              />
            ) : (
              <Skeleton className="h-36" />
            )}
          </li>
        ))}
      </ul>
      {d && (
        <p className="-mt-3 text-sm text-muted">
          Changes compare with the previous {d.period.days} day{d.period.days > 1 ? 's' : ''} (
          {describeRange(d.period.previous)}).
        </p>
      )}

      <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr] [&>*]:min-w-0">
        <Card>
          <h2 className="mb-4 flex items-center gap-2 font-heading text-xl font-semibold">
            <BarChart3 className="h-5 w-5 text-primary" aria-hidden /> Sales overview
          </h2>
          {!d ? (
            <Skeleton className="h-64" />
          ) : d.sales.length === 0 ? (
            <EmptyState icon={BarChart3} title="No sales in this period" />
          ) : (
            <GroupedBars data={d.sales} format={formatNaira} labels={['This period', prevLabel]} />
          )}
        </Card>
        <Card>
          <h2 className="mb-4 flex items-center gap-2 font-heading text-xl font-semibold">
            <PieChart className="h-5 w-5 text-primary" aria-hidden /> Service distribution
          </h2>
          {!d ? (
            <Skeleton className="h-64" />
          ) : d.distribution.length === 0 ? (
            <EmptyState icon={PieChart} title="No sales in this period" />
          ) : (
            <Donut
              data={d.distribution.map((x, i) => ({
                key: x.slug,
                name: x.name,
                value: x.revenue,
                share: x.share,
                color: categoryColor(x.slug, i),
              }))}
              format={compactNaira}
            />
          )}
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr] [&>*]:min-w-0">
        <RecentTransactions d={d} canOpen={can('transactions.read')} />
        <div className="space-y-6">
          <Balances />
          <Alerts alerts={d?.alerts} can={can} />
        </div>
      </div>

      <QuickActions can={can} />
      <QuickLinks can={can} />
    </div>
  );
}

function RecentTransactions({ d, canOpen }) {
  return (
    <Card padded={false} className="p-5 md:p-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="font-heading text-xl font-semibold">Recent transactions</h2>
        {canOpen && (
          <Link
            to="/admin/transactions"
            className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
          >
            View all <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        )}
      </div>
      {!d ? (
        <Skeleton className="h-56" />
      ) : d.recent.length === 0 ? (
        <EmptyState title="No transactions yet" />
      ) : (
        <div className="-mx-5 overflow-x-auto px-5 md:-mx-6 md:px-6">
          <table className="w-full min-w-[36rem] text-[15px]">
            <thead className="text-left text-sm text-muted">
              <tr>
                <th className="pb-2 font-medium">Date & time</th>
                <th className="pb-2 font-medium">User</th>
                <th className="pb-2 font-medium">Service</th>
                <th className="pb-2 text-right font-medium">Amount</th>
                <th className="pb-2 text-right font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {d.recent.map((t) => {
                const Icon = CATEGORY_ICONS[t.service.icon] || CATEGORY_ICONS.grid;
                return (
                  <tr key={t.reference} className="border-t border-line/60">
                    <td className="py-2.5 text-white/85">
                      {canOpen ? (
                        <Link
                          to={`/admin/transactions/${t.reference}`}
                          className="hover:text-primary hover:underline"
                        >
                          {formatLagos(t.createdAt)}
                        </Link>
                      ) : (
                        formatLagos(t.createdAt)
                      )}
                    </td>
                    <td className="py-2.5">
                      <Link to={`/admin/users/${t.user.id}`} className="hover:underline">
                        {t.user.name}
                      </Link>
                    </td>
                    <td className="py-2.5">
                      <span className="flex items-center gap-2">
                        <Icon className="h-4 w-4 text-primary" aria-hidden />
                        {t.service.name}
                      </span>
                    </td>
                    <td className="py-2.5 text-right font-medium tabular-nums">
                      {formatNaira(t.total)}
                    </td>
                    <td className="py-2.5 text-right">
                      <StatusBadge status={t.status} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function Balances() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['admin-balances'],
    queryFn: ({ signal }) => api('/admin/dashboard/balances', { signal }),
    staleTime: 60_000,
  });
  const refresh = async () => {
    const data = await api('/admin/dashboard/balances?refresh=1');
    qc.setQueryData(['admin-balances'], data);
  };
  const b = q.data;
  const rows =
    b &&
    [
      {
        icon: Zap,
        label: 'VTpass balance',
        value: b.vtpass.balance,
        note: b.vtpass.error
          ? 'Couldn’t refresh'
          : b.vtpass.refreshedAt
            ? `As of ${formatLagos(b.vtpass.refreshedAt)}`
            : null,
        warn: b.vtpass.floatWarning,
      },
      {
        icon: CreditCard,
        label: 'Paystack balance',
        value: b.paystack.balance,
        note: b.paystack.error || (b.paystack.mode === 'test' ? 'Test mode' : null),
      },
      {
        icon: Landmark,
        label: 'Customer wallets (total held)',
        value: b.wallets.total,
        note:
          b.wallets.count != null
            ? `Sum of all wallets · ${b.wallets.funded.toLocaleString()} of ${b.wallets.count.toLocaleString()} hold money`
            : 'Sum of every wallet balance',
        to: '/admin/wallet',
      },
      b.fees && {
        icon: Coins,
        label: 'Funding fees earned (all time)',
        value: b.fees.total,
        note: `Today ${formatNaira(b.fees.today)} · this month ${formatNaira(b.fees.month)}`,
        to: '/admin/wallet',
      },
    ].filter(Boolean);
  return (
    <Card>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="font-heading text-xl font-semibold">Balances</h2>
        <Button
          variant="ghost"
          size="sm"
          leftIcon={RefreshCw}
          onClick={refresh}
          aria-label="Refresh balances"
        >
          Refresh
        </Button>
      </div>
      {!b ? (
        <Skeleton className="h-36" />
      ) : (
        <ul className="divide-y divide-line">
          {rows.map((r) => (
            <li key={r.label} className="flex items-center gap-3 py-3">
              <r.icon className="h-6 w-6 shrink-0 text-primary" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="text-sm text-white/85">
                  {r.to ? (
                    <Link to={r.to} className="underline-offset-2 hover:underline">
                      {r.label}
                    </Link>
                  ) : (
                    r.label
                  )}
                </p>
                {r.note && <p className="truncate text-xs text-muted">{r.note}</p>}
              </div>
              <p
                className={cn(
                  'font-heading text-lg font-semibold tabular-nums',
                  r.warn && 'text-warning',
                )}
              >
                {r.value == null ? '—' : formatNaira(r.value)}
              </p>
            </li>
          ))}
        </ul>
      )}
      {b?.vtpass.floatWarning && (
        <Callout tone="warning" className="mt-3">
          The VTpass balance is low compared with what customers hold. Top up VTpass.
        </Callout>
      )}
    </Card>
  );
}

function Alerts({ alerts, can }) {
  const items = alerts ? ALERTS.filter(([k, , , perms]) => alerts[k] > 0 && can(...perms)) : null;
  return (
    <Card>
      <h2 className="mb-3 flex items-center gap-2 font-heading text-xl font-semibold">
        <AlertTriangle className="h-5 w-5 text-warning" aria-hidden /> Needs attention
      </h2>
      {!items ? (
        <Skeleton className="h-24" />
      ) : items.length === 0 ? (
        <p className="text-sm text-muted">Nothing waiting. All clear.</p>
      ) : (
        <ul className="space-y-1">
          {items.map(([k, label, to]) => (
            <li key={k}>
              <Link
                to={to}
                className="flex items-center justify-between gap-3 rounded-lg px-2 py-2 hover:bg-white/5"
              >
                <span className="text-[15px]">{label}</span>
                <span className="rounded-full bg-warning/20 px-2.5 py-0.5 text-sm font-semibold text-warning tabular-nums">
                  {alerts[k]}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Dashboards of the services the platform runs on. Each opens in a new tab; sign-in is theirs. */
export const QUICK_LINKS = [
  {
    name: 'Paystack',
    what: 'Payments, transfers and settlements',
    href: 'https://dashboard.paystack.com',
    perms: ['wallet.read', 'integrations.manage'],
  },
  {
    name: 'VTpass',
    what: 'Utility purchases and provider wallet',
    href: 'https://www.vtpass.com/dashboard',
    perms: ['vtpass.manage', 'integrations.manage'],
  },
  {
    name: 'Termii',
    what: 'SMS, sender IDs and delivery reports',
    href: 'https://accounts.termii.com',
    perms: ['notifications.broadcast', 'integrations.manage'],
  },
  {
    name: 'Tawk.to',
    what: 'Live chat with customers',
    href: 'https://dashboard.tawk.to',
    perms: ['support.manage', 'scripts.manage'],
  },
  {
    name: 'Google Cloud Console',
    what: 'Google sign-in and Firebase push',
    href: 'https://console.cloud.google.com',
    perms: ['integrations.manage', 'settings.manage'],
  },
  {
    name: 'hPanel',
    what: 'Hosting, domain, email and database',
    href: 'https://hpanel.hostinger.com',
    perms: ['settings.manage', 'integrations.manage'],
  },
];

function QuickLinks({ can }) {
  const items = QUICK_LINKS.filter((l) => can(...l.perms));
  if (!items.length) return null;
  return (
    <section aria-labelledby="links-h">
      <h2 id="links-h" className="mb-3 flex items-center gap-2 font-heading text-xl font-semibold">
        <ExternalLink className="h-5 w-5 text-primary" aria-hidden /> Quick links
      </h2>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {items.map((l) => (
          <li key={l.name}>
            <a
              href={l.href}
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-full items-center gap-3 rounded-card border border-line bg-surface-1 p-4 transition-colors hover:border-primary/60 hover:bg-white/5"
            >
              <span
                aria-hidden
                className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary/15 font-heading text-lg font-bold text-primary"
              >
                {l.name[0]}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{l.name}</span>
                <span className="block truncate text-sm text-muted">{l.what}</span>
              </span>
              <ExternalLink className="h-4 w-4 shrink-0 text-muted" aria-hidden />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

function QuickActions({ can }) {
  const items = QUICK.filter(([, , , perms]) => can(...perms));
  if (!items.length) return null;
  return (
    <section aria-labelledby="quick-h">
      <h2 id="quick-h" className="mb-3 flex items-center gap-2 font-heading text-xl font-semibold">
        <Zap className="h-5 w-5 text-primary" aria-hidden /> Quick actions
      </h2>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {items.map(([label, Icon, to]) => (
          <li key={label}>
            <Link
              to={to}
              className="flex h-full flex-col items-center gap-2 rounded-card border border-line bg-surface-1 px-3 py-5 text-center font-medium transition-colors hover:border-primary/60 hover:bg-white/5"
            >
              <Icon className="h-7 w-7 text-primary" aria-hidden />
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

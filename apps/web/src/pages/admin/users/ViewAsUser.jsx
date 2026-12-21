import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Eye } from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import {
  Card,
  StatusBadge,
  Badge,
  Callout,
  Skeleton,
  DataTable,
} from '../../../components/ui/index.js';
import { AdminPage } from '../../../components/admin/kit.jsx';
import { useCan, NoPermission } from '../../../components/admin/AdminGate.jsx';
import { api } from '../../../lib/api.js';
import { formatLagos } from '../../../lib/wallet.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';

/**
 * Read-only "view as user": what the customer sees on their dashboard, without any way
 * to act for them. Opening it is audit-logged on the server.
 */
export default function ViewAsUser() {
  const { id } = useParams();
  const can = useCan();
  const q = useQuery({
    queryKey: ['admin', 'user', id, 'view-as'],
    queryFn: () => api(`/admin/users/${id}/view-as`),
    enabled: can('users.impersonate'),
    staleTime: Infinity,
    retry: false,
  });
  const d = q.data;
  useDocumentMeta(d ? `Viewing as ${d.user.name} | Admin` : 'View as user | Admin');
  if (!can('users.impersonate')) return <NoPermission />;

  return (
    <AdminPage
      title={d ? `Viewing as ${d.user.name}` : 'View as user'}
      back={{ to: `/admin/users/${id}`, label: 'Back to user' }}
    >
      <div
        role="note"
        className="flex items-start gap-3 rounded-card border border-primary/50 bg-primary/10 p-4 text-[15px]"
      >
        <Eye className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
        <span>
          <strong className="font-semibold">Read-only.</strong> You’re seeing what this customer
          sees. You can’t buy, change settings or reply as them. This view is recorded in the audit
          log. Tokens and PINs are never shown.
        </span>
      </div>
      {q.isError && <Callout tone="danger">{q.error.message}</Callout>}
      {!d ? (
        q.isPending && <Skeleton className="h-72" />
      ) : (
        <div className="space-y-5">
          <div className="grid gap-5 md:grid-cols-2">
            <Card className="bg-[radial-gradient(120%_120%_at_0%_0%,rgba(251,188,4,0.18),transparent_60%)]">
              <p className="text-[15px] text-muted">Hi {d.user.firstName}, your wallet balance</p>
              <p className="mt-1 font-heading text-4xl font-bold tabular-nums">
                {formatNaira(d.balance)}
              </p>
            </Card>
            <Card>
              <p className="text-[15px] text-muted">
                Daily limit · Tier {d.limits.tier}
                {d.limits.label && !d.limits.label.includes(`Tier ${d.limits.tier}`)
                  ? ` (${d.limits.label})`
                  : ''}
              </p>
              <p className="mt-1 font-heading text-2xl font-bold tabular-nums">
                {formatNaira(d.limits.spentToday)}
                {d.limits.dailyLimit ? (
                  <span className="text-lg font-medium text-muted">
                    {' '}
                    of {formatNaira(d.limits.dailyLimit)}
                  </span>
                ) : null}
              </p>
              {d.limits.dailyLimit ? (
                <div
                  className="mt-3 h-2 overflow-hidden rounded-full bg-surface-3"
                  role="progressbar"
                  aria-label="Daily limit used"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.min(
                    100,
                    Math.round((d.limits.spentToday / d.limits.dailyLimit) * 100),
                  )}
                >
                  <div
                    className="h-full rounded-full bg-primary"
                    style={{
                      width: `${Math.min(100, (d.limits.spentToday / d.limits.dailyLimit) * 100)}%`,
                    }}
                  />
                </div>
              ) : null}
            </Card>
          </div>

          <Card padded={false} className="p-4">
            <h2 className="mb-3 px-1 font-heading text-lg font-semibold">Recent transactions</h2>
            <DataTable
              caption="Recent transactions"
              rowKey="reference"
              rows={d.recent}
              columns={[
                {
                  key: 's',
                  header: 'Service',
                  primary: true,
                  render: (t) => (
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{t.service.shortName}</span>
                      <span className="block truncate text-sm text-muted">{t.beneficiary}</span>
                    </span>
                  ),
                },
                {
                  key: 'a',
                  header: 'Amount',
                  align: 'right',
                  render: (t) => <span className="tabular-nums">{formatNaira(t.total)}</span>,
                },
                {
                  key: 'st',
                  header: 'Status',
                  render: (t) => <StatusBadge status={t.status} />,
                },
                {
                  key: 'd',
                  header: 'Date',
                  hideOnMobile: true,
                  render: (t) => (
                    <span className="text-sm text-muted">{formatLagos(t.createdAt)}</span>
                  ),
                },
              ]}
              empty={{ title: 'No transactions yet', description: 'Nothing bought yet.' }}
            />
          </Card>

          <div className="grid gap-5 lg:grid-cols-3">
            <MiniList
              title="Saved beneficiaries"
              empty="None saved."
              items={d.beneficiaries.map((b, i) => ({
                key: i,
                main: b.nickname || b.beneficiary,
                sub: `${b.service}${b.nickname ? ` · ${b.beneficiary}` : ''}`,
              }))}
            />
            <MiniList
              title="Scheduled purchases"
              empty="No schedules."
              items={d.schedules.map((s) => ({
                key: s.id,
                main: s.label || `${s.service} · ${s.beneficiary}`,
                sub: `${s.frequency}${s.nextRunAt ? ` · next ${formatLagos(s.nextRunAt)}` : ''}`,
                badge: <StatusBadge status={s.status} />,
              }))}
            />
            <MiniList
              title="Support tickets"
              empty="No tickets."
              items={d.tickets.map((t) => ({
                key: t.reference,
                main: t.subject,
                sub: `${t.reference} · ${formatLagos(t.lastMessageAt)}`,
                badge: <Badge>{t.status.replace(/_/g, ' ')}</Badge>,
              }))}
            />
          </div>
          <MiniList
            title="Notifications"
            empty="No notifications."
            items={d.notifications.map((n, i) => ({
              key: i,
              main: n.title,
              sub: `${n.body} · ${formatLagos(n.createdAt)}`,
              badge: n.read ? null : <Badge tone="primary">New</Badge>,
            }))}
          />
          <p className="text-sm text-muted">
            Need to act on this account? Go{' '}
            <Link to={`/admin/users/${id}`} className="text-primary underline">
              back to the user page
            </Link>
            .
          </p>
        </div>
      )}
    </AdminPage>
  );
}

function MiniList({ title, items, empty }) {
  return (
    <Card>
      <h2 className="mb-3 font-heading text-lg font-semibold">{title}</h2>
      {items.length ? (
        <ul className="divide-y divide-line">
          {items.map((it) => (
            <li key={it.key} className="flex items-start justify-between gap-3 py-2.5">
              <span className="min-w-0">
                <span className="block truncate text-[15px] font-medium">{it.main}</span>
                <span className="block text-sm text-muted">{it.sub}</span>
              </span>
              {it.badge}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[15px] text-muted">{empty}</p>
      )}
    </Card>
  );
}

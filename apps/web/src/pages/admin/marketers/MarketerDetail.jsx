import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, CheckCircle2, Clock, Download, UserCheck, Users } from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import {
  Badge,
  Button,
  Callout,
  Card,
  DataTable,
  Input,
  StatCard,
  useToast,
} from '../../../components/ui/index.js';
import { AdminPage, Facts, Pagination, TextArea } from '../../../components/admin/kit.jsx';
import { useCan, NoPermission } from '../../../components/admin/AdminGate.jsx';
import { api, apiDownload } from '../../../lib/api.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { formatLagos } from '../../../lib/wallet.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';

/** Admin › Marketers › one marketer: everyone they signed up, and when. */
export default function MarketerDetail() {
  const { id } = useParams();
  const can = useCan();
  const qc = useQueryClient();
  const toast = useToast();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const allowed = can('marketers.manage');
  const range = { ...(from && { from }), ...(to && { to }) };
  const q = useQuery({
    queryKey: ['admin', 'marketer', id, from, to, page],
    queryFn: () =>
      api(`/admin/marketers/${id}?${new URLSearchParams({ ...range, page: String(page) })}`),
    placeholderData: (p) => p,
    enabled: allowed,
  });
  const m = q.data;
  useDocumentMeta(m ? `${m.name} | Marketers | Admin` : 'Marketer | Admin');
  const [note, setNote] = useState(null);
  const update = useSubmit(async (body) => {
    const out = await api(`/admin/marketers/${id}`, { method: 'PUT', body });
    qc.invalidateQueries({ queryKey: ['admin', 'marketer', id] });
    qc.invalidateQueries({ queryKey: ['admin', 'marketers'] });
    toast.success(
      body.status
        ? body.status === 'active'
          ? 'Marketer reactivated.'
          : 'Marketer suspended.'
        : 'Saved.',
    );
    return out;
  });
  const exportCsv = useSubmit(() =>
    apiDownload(
      `/admin/marketers/${id}/signups.csv?${new URLSearchParams(range)}`,
      `marketer-${m?.code || id}-signups.csv`,
    ),
  );
  if (!allowed) return <NoPermission />;
  if (q.isError) return <Callout tone="danger">{q.error.message}</Callout>;
  if (!m) return <p className="text-muted">Loading…</p>;
  const reset = (fn) => (e) => {
    fn(e.target.value);
    setPage(1);
  };
  const ranged = Boolean(from || to);
  const columns = [
    {
      key: 'user',
      header: 'Customer',
      primary: true,
      render: (u) => (
        <Link to={`/admin/users/${u.id}`} className="block min-w-0 hover:text-primary">
          <span className="block truncate font-medium">{u.name}</span>
          <span className="block truncate text-xs text-muted">{u.email}</span>
        </Link>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (u) => (
        <Badge tone={u.active ? 'success' : 'neutral'}>
          {u.active ? 'Active' : 'Not bought yet'}
        </Badge>
      ),
    },
    {
      key: 'wallet',
      header: 'Wallet',
      hideOnMobile: true,
      render: (u) => <span className="tabular-nums">{formatNaira(u.walletBalance)}</span>,
    },
    {
      key: 'purchases',
      header: 'Purchases',
      render: (u) => <span className="tabular-nums">{u.purchases}</span>,
    },
    {
      key: 'spent',
      header: 'Total spent',
      hideOnMobile: true,
      render: (u) => <span className="tabular-nums">{formatNaira(u.spent)}</span>,
    },
    {
      key: 'joined',
      header: 'Signed up',
      render: (u) => <span className="text-sm text-muted">{formatLagos(u.joinedAt)}</span>,
    },
  ];
  return (
    <AdminPage
      title={m.name}
      description={`Marketer code ${m.code} · joined ${formatLagos(m.joinedAt)}`}
      back={{ to: '/admin/marketers', label: 'Marketers' }}
      actions={
        <>
          <Button
            variant="secondary"
            leftIcon={Download}
            loading={exportCsv.pending}
            onClick={() => exportCsv.run()}
          >
            Export CSV
          </Button>
          {m.status === 'active' ? (
            <Button
              variant="danger"
              leftIcon={Ban}
              loading={update.pending}
              onClick={() => update.run({ status: 'suspended' })}
            >
              Suspend
            </Button>
          ) : (
            <Button
              leftIcon={CheckCircle2}
              loading={update.pending}
              onClick={() => update.run({ status: 'active' })}
            >
              Reactivate
            </Button>
          )}
        </>
      }
    >
      {m.status !== 'active' && (
        <Callout tone="warning" title="Suspended">
          New customers can’t sign up with this code. Customers already signed up stay recorded.
        </Callout>
      )}
      {(update.error || exportCsv.error) && (
        <Callout tone="danger">{(update.error || exportCsv.error).message}</Callout>
      )}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard icon={Users} label="Total signed up" value={String(m.counts.total)} />
        <StatCard icon={UserCheck} label="Active (bought)" value={String(m.counts.active)} />
        <StatCard icon={Clock} label="Pending (not bought)" value={String(m.counts.pending)} />
        <StatCard icon={Users} label="This month" value={String(m.counts.thisMonth)} />
      </div>
      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="space-y-4 lg:col-span-1">
          <Facts
            items={[
              ['Status', m.status === 'active' ? 'Active' : 'Suspended'],
              [
                'Code',
                <span key="c" className="font-mono">
                  {m.code}
                </span>,
              ],
              ['Email', m.email],
              ['Phone', m.phone],
              ['State', m.state || '—'],
              [
                'Customer account',
                <Link key="u" to={`/admin/users/${m.userId}`} className="text-primary underline">
                  Open
                </Link>,
              ],
            ]}
          />
          <TextArea
            label="Team notes"
            hint="Only staff see these."
            rows={3}
            maxLength={2000}
            value={note ?? m.note ?? ''}
            onChange={(e) => setNote(e.target.value)}
          />
          <Button
            variant="secondary"
            size="sm"
            loading={update.pending}
            onClick={() => update.run({ note: note ?? m.note ?? '' })}
          >
            Save notes
          </Button>
        </Card>
        <Card padded={false} className="space-y-4 p-4 lg:col-span-2">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 className="font-heading text-lg font-semibold">
              Customers signed up{' '}
              {ranged && <span className="text-muted">({m.signups.total} in range)</span>}
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <Input label="From" type="date" value={from} onChange={reset(setFrom)} />
              <Input label="To" type="date" value={to} onChange={reset(setTo)} />
            </div>
          </div>
          <DataTable
            caption="Customers signed up"
            wide
            columns={columns}
            rows={m.signups.items}
            loading={q.isFetching && !m}
            empty={{
              icon: Users,
              title: 'No sign-ups yet',
              description: 'Customers who use this code appear here.',
            }}
          />
          <Pagination
            page={page}
            pageSize={m.signups.pageSize}
            total={m.signups.total}
            onPage={setPage}
          />
        </Card>
      </div>
    </AdminPage>
  );
}

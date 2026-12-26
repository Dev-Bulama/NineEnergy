import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Megaphone, UserPlus, Users } from 'lucide-react';
import {
  Badge,
  Callout,
  Card,
  DataTable,
  Input,
  Select,
  StatCard,
} from '../../../components/ui/index.js';
import { AdminPage, Pagination, useDebounced } from '../../../components/admin/kit.jsx';
import { useCan, NoPermission } from '../../../components/admin/AdminGate.jsx';
import { api } from '../../../lib/api.js';
import { formatLagos } from '../../../lib/wallet.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';

/** Admin › Marketers: every marketer, how many customers each signed up, and when. */
export default function Marketers() {
  useDocumentMeta('Marketers | Admin');
  const can = useCan();
  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const [status, setStatus] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const allowed = can('marketers.manage');
  const list = useQuery({
    queryKey: ['admin', 'marketers', q, status, from, to, page],
    queryFn: () =>
      api(
        `/admin/marketers?${new URLSearchParams({
          status,
          page: String(page),
          ...(q && { q }),
          ...(from && { from }),
          ...(to && { to }),
        })}`,
      ),
    placeholderData: (p) => p,
    enabled: allowed,
  });
  if (!allowed) return <NoPermission />;
  const d = list.data;
  const reset = (fn) => (e) => {
    fn(e.target.value);
    setPage(1);
  };
  const ranged = Boolean(from || to);
  const columns = [
    {
      key: 'name',
      header: 'Marketer',
      primary: true,
      render: (m) => (
        <Link to={`/admin/marketers/${m.id}`} className="block min-w-0 hover:text-primary">
          <span className="block truncate font-medium">{m.name}</span>
          <span className="block truncate text-xs text-muted">{m.email}</span>
        </Link>
      ),
    },
    {
      key: 'code',
      header: 'Code',
      render: (m) => <span className="font-mono text-sm">{m.code}</span>,
    },
    {
      key: 'signups',
      header: ranged ? 'Sign-ups in range' : 'Sign-ups',
      render: (m) => <span className="font-semibold tabular-nums">{m.signups}</span>,
    },
    {
      key: 'last',
      header: 'Last sign-up',
      hideOnMobile: true,
      render: (m) => (
        <span className="text-sm text-muted">
          {m.lastSignupAt ? formatLagos(m.lastSignupAt) : '—'}
        </span>
      ),
    },
    {
      key: 'state',
      header: 'State',
      hideOnMobile: true,
      render: (m) => <span className="text-sm">{m.state || '—'}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (m) => (
        <Badge tone={m.status === 'active' ? 'success' : 'warning'}>
          {m.status === 'active' ? 'Active' : 'Suspended'}
        </Badge>
      ),
    },
  ];
  return (
    <AdminPage
      title="Marketers"
      description="Customers who have made purchases can join as marketers from their account and get a marketer code. Everyone who signs up with a code is recorded against that marketer."
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <StatCard icon={Megaphone} label="Marketers" value={d ? d.total.toLocaleString() : '…'} />
        <StatCard
          icon={UserPlus}
          label={ranged ? 'Customers signed up in range' : 'Customers signed up by marketers'}
          value={d ? d.signupsInRange.toLocaleString() : '…'}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Input
          label="Search"
          placeholder="Name, email, phone or code"
          value={search}
          onChange={reset(setSearch)}
        />
        <Select
          label="Status"
          options={[
            { value: 'all', label: 'All' },
            { value: 'active', label: 'Active' },
            { value: 'suspended', label: 'Suspended' },
          ]}
          value={status}
          onChange={reset(setStatus)}
        />
        <Input label="Signed up from" type="date" value={from} onChange={reset(setFrom)} />
        <Input label="Signed up to" type="date" value={to} onChange={reset(setTo)} />
      </div>
      {list.isError && <Callout tone="danger">{list.error.message}</Callout>}
      <Card padded={false} className="p-4">
        <DataTable
          caption="Marketers"
          columns={columns}
          rows={d?.items || []}
          loading={list.isPending}
          empty={{
            icon: Users,
            title: 'No marketers yet',
            description:
              'Customers join from Marketer in their dashboard once they’ve made a purchase.',
          }}
        />
        {d && <Pagination page={page} pageSize={d.pageSize} total={d.total} onPage={setPage} />}
      </Card>
    </AdminPage>
  );
}

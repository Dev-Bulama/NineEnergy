import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Activity, Headphones, Search, MessageSquareText } from 'lucide-react';
import { Card, Button, Input, Select, Callout, DataTable } from '../../../components/ui/index.js';
import { AdminPage, Tabs, Pagination, useDebounced } from '../../../components/admin/kit.jsx';
import { useCan, NoPermission } from '../../../components/admin/AdminGate.jsx';
import { api } from '../../../lib/api.js';
import { formatLagos } from '../../../lib/wallet.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';
import { TicketStatusBadge, PriorityBadge, SlaBadge, CATEGORIES } from './shared.jsx';
import CannedReplies from './CannedReplies.jsx';

const QUEUES = [
  {
    value: 'waiting',
    label: 'Waiting on us',
    params: { status: 'awaiting_support' },
    count: 'awaitingSupport',
  },
  { value: 'mine', label: 'Mine', params: { status: 'open', assignee: 'me' }, count: 'mine' },
  {
    value: 'unassigned',
    label: 'Unassigned',
    params: { status: 'open', assignee: 'unassigned' },
    count: 'unassigned',
  },
  { value: 'open', label: 'All open', params: { status: 'open' } },
  { value: 'resolved', label: 'Resolved', params: { status: 'resolved' } },
  { value: 'closed', label: 'Closed', params: { status: 'closed' } },
  { value: 'all', label: 'All', params: {} },
];

export default function Inbox() {
  useDocumentMeta('Support | Admin');
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const queue = QUEUES.find((x) => x.value === params.get('queue')) || QUEUES[0];
  const [q, setQ] = useState('');
  const search = useDebounced(q.trim());
  const [priority, setPriority] = useState('');
  const [category, setCategory] = useState('');
  const [page, setPage] = useState(1);
  const [canned, setCanned] = useState(false);
  const repliedBy = params.get('repliedBy') || '';
  const oversee = can('support.oversee');
  const agents = useQuery({
    queryKey: ['admin', 'support', 'agents'],
    queryFn: () => api('/admin/support/agents'),
    enabled: oversee,
    staleTime: 5 * 60_000,
  });
  const qs = new URLSearchParams(
    Object.entries({
      ...queue.params,
      q: search,
      priority,
      category,
      repliedBy: oversee ? repliedBy : '',
      page,
    }).filter(([, v]) => v),
  ).toString();
  const list = useQuery({
    queryKey: ['admin', 'tickets', qs],
    queryFn: () => api(`/admin/tickets?${qs}`),
    placeholderData: (p) => p,
    refetchInterval: 60_000,
    enabled: can('support.manage'),
  });
  if (!can('support.manage')) return <NoPermission />;
  const s = list.data?.summary;

  const columns = [
    {
      key: 'subject',
      header: 'Ticket',
      primary: true,
      render: (t) => (
        <Link to={`/admin/support/${t.reference}`} className="block min-w-0 hover:text-primary">
          <span className="block truncate font-medium">{t.subject}</span>
          <span className="block font-mono text-xs text-muted">
            {t.reference} · {CATEGORIES[t.category] || t.category}
          </span>
        </Link>
      ),
    },
    {
      key: 'user',
      header: 'Customer',
      render: (t) => (
        <span className="block min-w-0 max-w-[14rem] text-sm">
          <span className="block truncate">{t.user.name}</span>
          <span className="block truncate text-xs text-muted">{t.user.email}</span>
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (t) => (
        <span className="flex flex-col items-start gap-1 max-lg:items-end">
          <TicketStatusBadge status={t.status} />
          <PriorityBadge priority={t.priority} />
        </span>
      ),
    },
    {
      key: 'sla',
      header: 'Reply due',
      render: (t) => (
        <span className="block">
          {t.sla ? <SlaBadge sla={t.sla} /> : <span className="text-muted">—</span>}
          <span className="mt-1 block text-xs text-muted lg:whitespace-nowrap">
            Last message {formatLagos(t.lastMessageAt)}
          </span>
        </span>
      ),
    },
    {
      key: 'assignee',
      header: 'Assignee',
      hideOnMobile: true,
      render: (t) => t.assignee?.name || <span className="text-muted">Unassigned</span>,
    },
  ];

  return (
    <AdminPage
      title="Support"
      description="Customer tickets, oldest wait first. Reply targets depend on priority."
      actions={
        <>
          {oversee && (
            <Button as={Link} to="/admin/support/activity" variant="secondary" leftIcon={Activity}>
              Staff activity
            </Button>
          )}
          <Button variant="secondary" leftIcon={MessageSquareText} onClick={() => setCanned(true)}>
            Canned replies
          </Button>
        </>
      }
    >
      {s?.breached > 0 && (
        <Callout
          tone="danger"
          title={`${s.breached} ${s.breached === 1 ? 'ticket is' : 'tickets are'} overdue`}
        >
          These customers have waited longer than the reply target.
        </Callout>
      )}
      <Tabs
        label="Ticket queues"
        value={queue.value}
        onChange={(v) => {
          setPage(1);
          setParams({
            ...(v === 'waiting' ? {} : { queue: v }),
            ...(repliedBy ? { repliedBy } : {}),
          });
        }}
        tabs={QUEUES.map((x) => ({ ...x, count: x.count && s ? s[x.count] : undefined }))}
      />
      <Card padded={false} className="p-4" role="tabpanel" aria-label={queue.label}>
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <Input
            className="w-full sm:w-auto sm:min-w-[14rem] sm:flex-1"
            label="Search"
            placeholder="Reference, subject, name or email"
            leftIcon={Search}
            value={q}
            onChange={(e) => {
              setPage(1);
              setQ(e.target.value);
            }}
            onClear={q ? () => setQ('') : undefined}
          />
          <Select
            className="min-w-[8rem] flex-1 sm:w-40 sm:flex-none"
            label="Priority"
            options={[
              { value: '', label: 'Any' },
              { value: 'high', label: 'High' },
              { value: 'normal', label: 'Normal' },
              { value: 'low', label: 'Low' },
            ]}
            value={priority}
            onChange={(e) => {
              setPage(1);
              setPriority(e.target.value);
            }}
          />
          <Select
            className="min-w-[8rem] flex-1 sm:w-44 sm:flex-none"
            label="Topic"
            options={[
              { value: '', label: 'Any topic' },
              ...Object.entries(CATEGORIES).map(([value, label]) => ({ value, label })),
            ]}
            value={category}
            onChange={(e) => {
              setPage(1);
              setCategory(e.target.value);
            }}
          />
          {oversee && (
            <Select
              className="min-w-[10rem] flex-1 sm:w-48 sm:flex-none"
              label="Replied by"
              options={[
                { value: '', label: 'Anyone' },
                ...(agents.data?.agents || []).map((a) => ({ value: a.id, label: a.name })),
              ]}
              value={repliedBy}
              onChange={(e) => {
                setPage(1);
                const next = new URLSearchParams(params);
                if (e.target.value) next.set('repliedBy', e.target.value);
                else next.delete('repliedBy');
                setParams(next);
              }}
            />
          )}
        </div>
        {list.isError ? (
          <Callout tone="danger">{list.error.message}</Callout>
        ) : (
          <>
            <DataTable
              wide
              caption="Support tickets"
              rowKey="reference"
              loading={list.isLoading}
              rows={list.data?.items || []}
              columns={columns}
              empty={{
                icon: Headphones,
                title: 'Nothing in this queue',
                description: 'New tickets from customers land in “Waiting on us”.',
              }}
            />
            {list.data && (
              <Pagination
                page={page}
                pageSize={list.data.pageSize}
                total={list.data.total}
                onPage={setPage}
              />
            )}
          </>
        )}
      </Card>
      <CannedReplies open={canned} onClose={() => setCanned(false)} />
    </AdminPage>
  );
}

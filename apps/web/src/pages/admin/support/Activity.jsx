import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Lock, MessageSquare, Users } from 'lucide-react';
import { Badge, Button, Card, Callout, DataTable, Skeleton } from '../../../components/ui/index.js';
import { AdminPage, Pagination, Tabs } from '../../../components/admin/kit.jsx';
import { useCan, NoPermission } from '../../../components/admin/AdminGate.jsx';
import { api } from '../../../lib/api.js';
import { formatLagos } from '../../../lib/wallet.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';
import { cn } from '../../../lib/cn.js';
import { TicketStatusBadge } from './shared.jsx';

const minutes = (m) => {
  if (m == null) return '—';
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h} h ${m % 60} min` : `${Math.round(h / 24)} days`;
};

/**
 * Admin › Support › Staff activity (support.oversee): how each agent is handling tickets and
 * exactly what they've said to customers, for coaching and quality checks.
 */
export default function Activity() {
  useDocumentMeta('Staff activity | Support | Admin');
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const days = Number(params.get('days')) || 30;
  const selected = params.get('staff');
  const q = useQuery({
    queryKey: ['admin', 'support', 'activity', days],
    queryFn: () => api(`/admin/support/activity?days=${days}`),
    enabled: can('support.oversee'),
  });
  if (!can('support.oversee')) return <NoPermission />;
  const set = (patch) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) v ? next.set(k, v) : next.delete(k);
    setParams(next);
  };
  const rows = q.data?.staff || [];
  const person = rows.find((r) => r.id === selected);

  const columns = [
    {
      key: 'name',
      header: 'Staff member',
      primary: true,
      render: (r) => (
        <button
          type="button"
          onClick={() => set({ staff: r.id })}
          aria-pressed={r.id === selected}
          className={cn(
            'text-left font-medium hover:text-primary',
            r.id === selected && 'text-primary',
          )}
        >
          {r.name}
        </button>
      ),
    },
    { key: 'replies', header: 'Replies', render: (r) => r.replies },
    { key: 'notes', header: 'Internal notes', render: (r) => r.notes },
    { key: 'tickets', header: 'Tickets', render: (r) => r.tickets },
    {
      key: 'first',
      header: 'Avg first reply',
      render: (r) => (
        <span title={`${r.firstResponses} first replies`}>
          {minutes(r.avgFirstResponseMinutes)}
        </span>
      ),
    },
    { key: 'open', header: 'Open, assigned', render: (r) => r.openAssigned },
  ];

  return (
    <AdminPage
      title="Staff activity"
      description="How each team member is handling tickets, and what they’re saying to customers."
      back={{ to: '/admin/support', label: 'Support' }}
    >
      <Tabs
        label="Period"
        value={String(days)}
        onChange={(v) => set({ days: v === '30' ? null : v })}
        tabs={[
          { value: '7', label: 'Last 7 days' },
          { value: '30', label: 'Last 30 days' },
          { value: '90', label: 'Last 90 days' },
        ]}
      />
      {q.isError && <Callout tone="danger">{q.error.message}</Callout>}
      <Card padded={false} className="p-4">
        <DataTable
          caption="Ticket activity by staff member"
          rowKey="id"
          loading={q.isLoading}
          rows={rows}
          columns={columns}
          empty={{
            icon: Users,
            title: 'No support staff yet',
            description: 'Give someone the Support role in Settings › Roles & staff.',
          }}
        />
        <p className="mt-3 text-sm text-muted">
          Pick a name to read their replies. “Avg first reply” is the time from a customer opening a
          ticket to that person’s first answer.
        </p>
      </Card>
      {selected && <StaffMessages id={selected} name={person?.name} />}
    </AdminPage>
  );
}

function StaffMessages({ id, name }) {
  const [page, setPage] = useState(1);
  const q = useQuery({
    queryKey: ['admin', 'support', 'activity', 'staff', id, page],
    queryFn: () => api(`/admin/support/activity/${id}?page=${page}`),
    placeholderData: (p) => p,
  });
  const who = name || q.data?.staff.name || 'Staff member';
  return (
    <section aria-labelledby="said-h" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="said-h" className="font-heading text-xl font-semibold">
          What {who} wrote
        </h2>
        <div className="flex flex-wrap gap-2">
          <Button
            as={Link}
            size="sm"
            variant="secondary"
            to={`/admin/support?queue=all&repliedBy=${id}`}
          >
            Their tickets
          </Button>
          <Button
            as={Link}
            size="sm"
            variant="secondary"
            leftIcon={MessageSquare}
            to={`/admin/messages?to=${id}`}
          >
            Message {who.split(' ')[0]}
          </Button>
        </div>
      </div>
      {q.isPending && <Skeleton className="h-48" />}
      {q.isError && <Callout tone="danger">{q.error.message}</Callout>}
      {q.data?.items.length === 0 && (
        <p className="text-[15px] text-muted">Nothing written on tickets yet.</p>
      )}
      <ul className="space-y-3">
        {q.data?.items.map((m) => (
          <li key={m.id}>
            <Card
              className={cn('space-y-2', m.internal && 'border-dashed border-warning/60')}
              as="article"
              aria-label={`${m.internal ? 'Internal note' : 'Reply'} on ${m.ticket.reference}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <Link
                  to={`/admin/support/${m.ticket.reference}`}
                  className="min-w-0 truncate font-medium hover:text-primary"
                >
                  <span className="font-mono">{m.ticket.reference}</span> · {m.ticket.subject} ·{' '}
                  {m.ticket.customer}
                </Link>
                <span className="flex items-center gap-2">
                  {m.internal ? (
                    <Badge tone="warning">
                      <Lock className="mr-1 inline h-3 w-3" aria-hidden />
                      Internal note
                    </Badge>
                  ) : (
                    <Badge tone="info">To customer</Badge>
                  )}
                  <TicketStatusBadge status={m.ticket.status} />
                </span>
              </div>
              <p className="whitespace-pre-wrap break-words text-[15px]">{m.body}</p>
              <p className="text-xs text-muted">{formatLagos(m.createdAt)}</p>
            </Card>
          </li>
        ))}
      </ul>
      {q.data && (
        <Pagination page={page} pageSize={q.data.pageSize} total={q.data.total} onPage={setPage} />
      )}
    </section>
  );
}

import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, History, Lock, MessageSquare } from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import { API_BASE, api } from '../../../lib/api.js';
import { Card, Button, Select, Callout, Skeleton, useToast } from '../../../components/ui/index.js';
import {
  AdminPage,
  Facts,
  Tabs,
  TextArea,
  UserStatusBadge,
} from '../../../components/admin/kit.jsx';
import { useCan, NoPermission } from '../../../components/admin/AdminGate.jsx';
import { useSubmit } from '../../../lib/useSubmit.js';
import { useAuth } from '../../../lib/auth.jsx';
import { formatLagos } from '../../../lib/wallet.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';
import { cn } from '../../../lib/cn.js';
import { TicketStatusBadge, SlaBadge, CATEGORIES, TICKET_STATUS } from './shared.jsx';
import { useCanned } from './CannedReplies.jsx';

export default function Ticket() {
  const { reference } = useParams();
  useDocumentMeta(`${reference} | Support | Admin`);
  const can = useCan();
  const { user } = useAuth();
  const qc = useQueryClient();
  const key = ['admin', 'ticket', reference];
  const t = useQuery({
    queryKey: key,
    queryFn: () => api(`/admin/tickets/${reference}`),
    enabled: can('support.manage'),
    refetchInterval: 30_000,
  });
  const agents = useQuery({
    queryKey: ['admin', 'support', 'agents'],
    queryFn: () => api('/admin/support/agents'),
    enabled: can('support.manage'),
    staleTime: 5 * 60_000,
  });
  if (!can('support.manage')) return <NoPermission />;
  const back = { to: '/admin/support', label: 'Support' };
  if (t.isError)
    return (
      <AdminPage title="Ticket" back={back}>
        <Callout tone="danger">{t.error.message}</Callout>
      </AdminPage>
    );
  if (!t.data)
    return (
      <AdminPage title={reference} back={back}>
        <Skeleton className="h-96" />
      </AdminPage>
    );
  const d = t.data;
  const update = (data) => {
    qc.setQueryData(key, data);
    qc.invalidateQueries({ queryKey: ['admin', 'tickets'] });
  };
  return (
    <AdminPage
      title={d.subject}
      description={`${d.reference} · ${CATEGORIES[d.category] || d.category} · opened ${formatLagos(d.createdAt)}`}
      back={back}
    >
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-5">
          <Card>
            <ol className="space-y-4" aria-label="Messages">
              {d.messages.map((m) => (
                <li
                  key={m.id}
                  className={cn('flex', m.fromStaff ? 'justify-end' : 'justify-start')}
                >
                  <div
                    data-testid={m.internal ? 'internal-note' : undefined}
                    className={cn(
                      'max-w-[85%] space-y-2 rounded-2xl px-4 py-3',
                      m.internal
                        ? 'rounded-tr-sm border border-dashed border-warning/60 bg-warning/10'
                        : m.fromStaff
                          ? 'rounded-tr-sm bg-primary/15 ring-1 ring-inset ring-primary/30'
                          : 'rounded-tl-sm border border-line bg-surface-2',
                    )}
                  >
                    <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted">
                      {m.internal && (
                        <span className="inline-flex items-center gap-1 font-semibold text-warning">
                          <Lock className="h-3.5 w-3.5" aria-hidden /> Internal note ·
                        </span>
                      )}
                      <span className="font-semibold text-white">
                        {m.fromStaff ? m.authorName || m.author : m.author}
                        {m.fromStaff && !m.internal && ' (staff)'}
                      </span>
                      <span>· {formatLagos(m.createdAt)}</span>
                    </p>
                    <p className="whitespace-pre-wrap break-words text-[15px]">{m.body}</p>
                    {m.attachments.length > 0 && (
                      <ul className="flex flex-wrap gap-2">
                        {m.attachments.map((a) => (
                          <li key={a.id}>
                            <a
                              href={`${API_BASE}/uploads/${a.id}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1 text-sm hover:border-primary"
                            >
                              <FileText className="h-4 w-4" aria-hidden />
                              <span className="max-w-[10rem] truncate">
                                {a.name || 'Attachment'}
                              </span>
                            </a>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </Card>
          {d.status === 'closed' ? (
            <Callout tone="info">This ticket is closed. Reopen it from the panel to reply.</Callout>
          ) : (
            <Composer reference={d.reference} onSent={update} />
          )}
        </div>
        <div className="space-y-5">
          <Manage ticket={d} agents={agents.data?.agents || []} onSaved={update} />
          {d.assignee && d.assignee.id !== user?.id && (
            <Button
              as={Link}
              variant="secondary"
              fullWidth
              leftIcon={MessageSquare}
              to={`/admin/messages?to=${d.assignee.id}&ticket=${d.reference}`}
            >
              Message {d.assignee.name.split(' ')[0]} about this ticket
            </Button>
          )}
          <Timeline items={d.timeline || []} />
          <Card>
            <h2 className="mb-3 font-heading text-lg font-semibold">Customer</h2>
            <Facts
              items={[
                [
                  'Name',
                  can('users.read') ? (
                    <Link to={`/admin/users/${d.customer.id}`} className="hover:text-primary">
                      {d.customer.name}
                    </Link>
                  ) : (
                    d.customer.name
                  ),
                ],
                ['Email', d.customer.email],
                ['Phone', d.customer.phone],
                ['Account', <UserStatusBadge key="s" status={d.customer.status} />],
                ['KYC tier', `Tier ${d.customer.kycTier}`],
                d.customer.balance != null && ['Balance', formatNaira(d.customer.balance)],
                d.transactionReference && [
                  'Transaction',
                  can('transactions.read') ? (
                    <Link
                      to={`/admin/transactions/${d.transactionReference}`}
                      className="font-mono text-sm hover:text-primary"
                    >
                      {d.transactionReference}
                    </Link>
                  ) : (
                    d.transactionReference
                  ),
                ],
              ]}
            />
            {d.otherTickets.length > 0 && (
              <>
                <h3 className="mb-2 mt-5 text-sm font-semibold text-muted">Other tickets</h3>
                <ul className="space-y-2">
                  {d.otherTickets.map((o) => (
                    <li key={o.reference} className="flex items-center justify-between gap-2">
                      <Link
                        to={`/admin/support/${o.reference}`}
                        className="min-w-0 truncate text-sm hover:text-primary"
                      >
                        {o.subject}
                      </Link>
                      <TicketStatusBadge status={o.status} />
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Card>
        </div>
      </div>
    </AdminPage>
  );
}

function Manage({ ticket, agents, onSaved }) {
  const toast = useToast();
  const save = useSubmit(async (body) => {
    const out = await api(`/admin/tickets/${ticket.reference}`, { method: 'PATCH', body });
    onSaved(out);
    toast.success('Ticket updated');
  });
  return (
    <Card>
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="font-heading text-lg font-semibold">Ticket</h2>
        {ticket.sla ? <SlaBadge sla={ticket.sla} /> : <TicketStatusBadge status={ticket.status} />}
      </div>
      {save.error && (
        <Callout tone="danger" className="mb-4">
          {save.error.message}
        </Callout>
      )}
      <div className="space-y-4">
        <Select
          label="Status"
          options={Object.entries(TICKET_STATUS).map(([value, [label]]) => ({ value, label }))}
          value={ticket.status}
          disabled={save.pending}
          onChange={(e) => save.run({ status: e.target.value })}
        />
        <Select
          label="Priority"
          options={[
            { value: 'high', label: 'High' },
            { value: 'normal', label: 'Normal' },
            { value: 'low', label: 'Low' },
          ]}
          value={ticket.priority}
          disabled={save.pending}
          onChange={(e) => save.run({ priority: e.target.value })}
        />
        <Select
          label="Assignee"
          options={[
            { value: '', label: 'Unassigned' },
            ...agents.map((a) => ({ value: a.id, label: a.name })),
          ]}
          value={ticket.assignee?.id || ''}
          disabled={save.pending}
          onChange={(e) => save.run({ assignedTo: e.target.value || null })}
        />
      </div>
    </Card>
  );
}

function Timeline({ items }) {
  if (!items.length) return null;
  return (
    <Card>
      <h2 className="mb-3 flex items-center gap-2 font-heading text-lg font-semibold">
        <History className="h-5 w-5 text-primary" aria-hidden /> Activity
      </h2>
      <ol className="space-y-3 border-l border-line pl-4" aria-label="Ticket activity">
        {items.map((e, i) => (
          <li key={i} className="relative text-sm">
            <span
              className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-primary"
              aria-hidden
            />
            <p>
              {e.actor && <span className="font-semibold">{e.actor} </span>}
              {e.text}
            </p>
            <p className="text-xs text-muted">{formatLagos(e.at)}</p>
          </li>
        ))}
      </ol>
    </Card>
  );
}

function Composer({ reference, onSent }) {
  const toast = useToast();
  const canned = useCanned();
  const [message, setMessage] = useState('');
  const [mode, setMode] = useState('reply');
  const note = mode === 'note';
  const send = useSubmit(async (status) => {
    const out = note
      ? await api(`/admin/tickets/${reference}/notes`, {
          method: 'POST',
          body: { message: message.trim() },
        })
      : await api(`/admin/tickets/${reference}/reply`, {
          method: 'POST',
          body: { message: message.trim(), ...(status ? { status } : {}) },
        });
    setMessage('');
    onSent(out);
    toast.success(
      note
        ? 'Internal note added'
        : status === 'resolved'
          ? 'Reply sent and ticket resolved'
          : 'Reply sent',
    );
  });
  const items = canned.data?.items || [];
  return (
    <Card className={cn(note && 'border-dashed border-warning/60')}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-heading text-lg font-semibold">{note ? 'Internal note' : 'Reply'}</h2>
        <Tabs
          label="Message type"
          value={mode}
          onChange={setMode}
          tabs={[
            { value: 'reply', label: 'Reply to customer' },
            { value: 'note', label: 'Internal note' },
          ]}
        />
      </div>
      <div className="space-y-4">
        {!note && items.length > 0 && (
          <Select
            label="Insert a canned reply"
            options={[
              { value: '', label: 'Choose…' },
              ...items.map((c) => ({ value: String(c.id), label: c.title })),
            ]}
            value=""
            onChange={(e) => {
              const c = items.find((x) => String(x.id) === e.target.value);
              if (c) setMessage((m) => (m.trim() ? `${m.trim()}\n\n${c.body}` : c.body));
            }}
          />
        )}
        <TextArea
          label={note ? 'Note for staff' : 'Message to the customer'}
          rows={5}
          maxLength={5000}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          hint={
            note
              ? 'Only staff can see this. The customer isn’t told.'
              : 'The customer sees this as from the Support team and gets an email.'
          }
          error={send.fields.message}
        />
        {send.error && !send.fields.message && (
          <Callout tone="danger">{send.error.message}</Callout>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          {!note && (
            <Button
              variant="secondary"
              disabled={!message.trim()}
              loading={send.pending}
              onClick={() => send.run('resolved')}
            >
              Send and resolve
            </Button>
          )}
          <Button disabled={!message.trim()} loading={send.pending} onClick={() => send.run()}>
            {note ? 'Add note' : 'Send reply'}
          </Button>
        </div>
      </div>
    </Card>
  );
}

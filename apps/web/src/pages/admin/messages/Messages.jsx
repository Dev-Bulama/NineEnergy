import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCheck, Megaphone, MessagesSquare, PenSquare, Search, Ticket } from 'lucide-react';
import {
  Badge,
  Button,
  Callout,
  Card,
  EmptyState,
  Input,
  Modal,
  Select,
  Skeleton,
  useToast,
} from '../../../components/ui/index.js';
import { AdminPage, Pagination, Tabs, TextArea } from '../../../components/admin/kit.jsx';
import { api } from '../../../lib/api.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { formatLagos } from '../../../lib/wallet.js';
import { audienceLabel, useStaffDirectory } from '../../../lib/staffMessages.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';
import { cn } from '../../../lib/cn.js';

/** Admin › Messages: internal conversations between staff, and announcements. */
export default function Messages() {
  useDocumentMeta('Messages | Admin');
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [compose, setCompose] = useState(() =>
    params.get('to')
      ? { kind: 'message', to: params.get('to'), ticket: params.get('ticket') }
      : null,
  );
  const list = useQuery({
    queryKey: ['staff-messages', 'list', filter, page],
    queryFn: () => api(`/admin/messages?filter=${filter}&page=${page}`),
    placeholderData: (p) => p,
    refetchInterval: 45_000,
  });
  const dir = useStaffDirectory();
  const closeCompose = () => {
    setCompose(null);
    if (params.get('to')) setParams({}, { replace: true });
  };

  return (
    <AdminPage
      title="Messages"
      description="Talk to colleagues, coach on tickets and send announcements. Customers never see these."
      actions={
        <>
          {dir.data?.canAnnounce && (
            <Button
              variant="secondary"
              leftIcon={Megaphone}
              onClick={() => setCompose({ kind: 'announcement' })}
            >
              New announcement
            </Button>
          )}
          <Button leftIcon={PenSquare} onClick={() => setCompose({ kind: 'message' })}>
            New message
          </Button>
        </>
      }
    >
      <div className="grid gap-5 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <div className={cn('min-w-0 space-y-3', id && 'max-lg:hidden')}>
          <Tabs
            label="Show"
            value={filter}
            onChange={(v) => {
              setFilter(v);
              setPage(1);
            }}
            tabs={[
              { value: 'all', label: 'All' },
              { value: 'unread', label: 'Unread', count: list.data?.unread },
              { value: 'announcements', label: 'Announcements' },
            ]}
          />
          {list.isPending && <Skeleton className="h-64" />}
          {list.isError && <Callout tone="danger">{list.error.message}</Callout>}
          {list.data?.items.length === 0 && (
            <EmptyState
              icon={MessagesSquare}
              title="No messages yet"
              description="Start a conversation with a colleague."
            />
          )}
          <ul className="space-y-2" aria-label="Conversations">
            {list.data?.items.map((t) => (
              <li key={t.id}>
                <Link
                  to={`/admin/messages/${t.id}`}
                  aria-current={t.id === id ? 'page' : undefined}
                  className={cn(
                    'block rounded-card border p-3 transition-colors',
                    t.id === id
                      ? 'border-primary bg-primary/10'
                      : 'border-line bg-surface-1 hover:border-line-strong',
                  )}
                >
                  <span className="flex items-center gap-2">
                    {t.kind === 'announcement' && (
                      <Megaphone className="h-4 w-4 shrink-0 text-primary" aria-hidden />
                    )}
                    <span className={cn('min-w-0 flex-1 truncate', t.unread && 'font-semibold')}>
                      {t.subject}
                    </span>
                    {t.unread && (
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full bg-primary"
                        aria-label="Unread"
                      />
                    )}
                  </span>
                  <span className="mt-0.5 block truncate text-sm text-muted">
                    {t.kind === 'announcement'
                      ? `Announcement · ${audienceLabel(t.audience, dir.data?.roles)}`
                      : t.with}
                    {t.ticketReference && ` · ${t.ticketReference}`}
                  </span>
                  <span className="mt-1 block truncate text-sm">{t.preview}</span>
                  <span className="mt-1 flex items-center justify-between gap-2 text-xs text-muted">
                    {formatLagos(t.lastMessageAt)}
                    {t.needsAck && <Badge tone="warning">Please acknowledge</Badge>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {list.data && list.data.total > list.data.pageSize && (
            <Pagination
              page={page}
              pageSize={list.data.pageSize}
              total={list.data.total}
              onPage={setPage}
            />
          )}
        </div>
        <div className={cn('min-w-0', !id && 'max-lg:hidden')}>
          {id ? (
            <Thread id={id} roles={dir.data?.roles} />
          ) : (
            <Card className="grid min-h-[16rem] place-items-center text-center text-muted">
              Pick a conversation, or start a new one.
            </Card>
          )}
        </div>
      </div>
      {compose && <Compose initial={compose} dir={dir.data} onClose={closeCompose} />}
    </AdminPage>
  );
}

function Thread({ id, roles }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [text, setText] = useState('');
  const end = useRef(null);
  const key = ['staff-messages', 'thread', id];
  const q = useQuery({
    queryKey: key,
    queryFn: () => api(`/admin/messages/${id}`),
    refetchInterval: 20_000,
  });
  const fresh = (data) => {
    qc.setQueryData(key, data);
    qc.invalidateQueries({ queryKey: ['staff-messages', 'list'] });
    qc.invalidateQueries({ queryKey: ['staff-messages', 'unread'] });
  };
  useEffect(() => {
    if (q.data) {
      qc.invalidateQueries({ queryKey: ['staff-messages', 'list'] });
      qc.invalidateQueries({ queryKey: ['staff-messages', 'unread'] });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.data?.id, q.data?.messages.length]);
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'nearest' });
  }, [q.data?.messages.length]);
  const send = useSubmit(async () => {
    fresh(
      await api(`/admin/messages/${id}/reply`, { method: 'POST', body: { message: text.trim() } }),
    );
    setText('');
  });
  const ack = useSubmit(async () => {
    fresh(await api(`/admin/messages/${id}/acknowledge`, { method: 'POST' }));
    toast.success('Acknowledged');
  });

  if (q.isPending) return <Skeleton className="h-96" />;
  if (q.isError) return <Callout tone="danger">{q.error.message}</Callout>;
  const t = q.data;
  const announcement = t.kind === 'announcement';
  const acked = t.members?.filter((m) => m.acknowledgedAt).length;
  return (
    <div className="space-y-4">
      <Link
        to="/admin/messages"
        className="text-sm font-medium text-primary hover:underline lg:hidden"
      >
        ← All messages
      </Link>
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 font-heading text-xl font-semibold">
              {announcement && <Megaphone className="h-5 w-5 text-primary" aria-hidden />}
              {t.subject}
            </h2>
            <p className="mt-1 text-sm text-muted">
              {announcement
                ? `Announcement to ${audienceLabel(t.audience, roles)} · ${t.memberCount - 1} people`
                : `${t.memberCount} people`}
            </p>
          </div>
          {t.ticketReference && (
            <Button
              as={Link}
              size="sm"
              variant="secondary"
              leftIcon={Ticket}
              to={`/admin/support/${t.ticketReference}`}
            >
              {t.ticketReference}
            </Button>
          )}
        </div>
        <ol className="mt-5 space-y-4" aria-label="Messages">
          {t.messages.map((m) => (
            <li key={m.id} className={cn('flex', m.author.me ? 'justify-end' : 'justify-start')}>
              <div
                className={cn(
                  'max-w-[85%] rounded-2xl px-4 py-3',
                  m.author.me
                    ? 'rounded-tr-sm bg-primary/15 ring-1 ring-inset ring-primary/30'
                    : 'rounded-tl-sm border border-line bg-surface-2',
                )}
              >
                <p className="text-xs text-muted">
                  <span className="font-semibold text-white">
                    {m.author.me ? 'You' : m.author.name}
                  </span>{' '}
                  · {formatLagos(m.createdAt)}
                </p>
                <p className="mt-1 whitespace-pre-wrap break-words text-[15px]">{m.body}</p>
              </div>
            </li>
          ))}
        </ol>
        <div ref={end} />
      </Card>

      {announcement && !t.canReply && (
        <Card className="flex flex-wrap items-center justify-between gap-3">
          {t.acknowledgedAt ? (
            <p className="flex items-center gap-2 text-[15px]">
              <CheckCheck className="h-5 w-5 text-success" aria-hidden />
              You acknowledged this on {formatLagos(t.acknowledgedAt)}.
            </p>
          ) : (
            <>
              <p className="text-[15px]">Please confirm you’ve read and understood this.</p>
              <Button loading={ack.pending} onClick={() => ack.run()}>
                I’ve read this
              </Button>
            </>
          )}
          {ack.error && <Callout tone="danger">{ack.error.message}</Callout>}
        </Card>
      )}

      {t.canReply && (
        <Card>
          <TextArea
            label={announcement ? 'Follow-up to everyone' : 'Reply'}
            rows={3}
            maxLength={5000}
            value={text}
            onChange={(e) => setText(e.target.value)}
            error={send.fields.message}
            hint={announcement ? 'Everyone will be asked to acknowledge again.' : undefined}
          />
          {send.error && !send.fields.message && (
            <Callout tone="danger" className="mt-3">
              {send.error.message}
            </Callout>
          )}
          <div className="mt-3 flex justify-end">
            <Button disabled={!text.trim()} loading={send.pending} onClick={() => send.run()}>
              Send
            </Button>
          </div>
        </Card>
      )}

      {t.members && (
        <Card>
          <h3 className="mb-3 font-heading text-lg font-semibold">
            {announcement ? `Acknowledged: ${acked} of ${t.members.length}` : 'Read by'}
          </h3>
          <ul className="grid gap-2 sm:grid-cols-2">
            {t.members.map((m) => {
              const done = announcement ? Boolean(m.acknowledgedAt) : m.readLatest;
              return (
                <li key={m.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="truncate">
                    {m.name}
                    {m.me && ' (you)'}
                  </span>
                  <Badge tone={done ? 'success' : 'neutral'}>
                    {done
                      ? announcement
                        ? 'Acknowledged'
                        : 'Read'
                      : announcement
                        ? 'Not yet'
                        : 'Unread'}
                  </Badge>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}

function Compose({ initial, dir, onClose }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const announcement = initial.kind === 'announcement';
  const [to, setTo] = useState(initial.to ? [initial.to] : []);
  const [find, setFind] = useState('');
  const [audience, setAudience] = useState('all');
  const [form, setForm] = useState({
    subject: initial.ticket ? `About ticket ${initial.ticket}` : '',
    message: '',
    ticketReference: initial.ticket || '',
  });
  const shown = useMemo(() => {
    const staff = dir?.staff || [];
    const f = find.trim().toLowerCase();
    return f
      ? staff.filter((s) => `${s.name} ${s.roles.join(' ')}`.toLowerCase().includes(f))
      : staff;
  }, [dir, find]);
  const send = useSubmit(async () => {
    const body = announcement
      ? { announcement: true, audience, subject: form.subject, message: form.message }
      : {
          to,
          subject: form.subject,
          message: form.message,
          ...(form.ticketReference ? { ticketReference: form.ticketReference } : {}),
        };
    const out = await api('/admin/messages', { method: 'POST', body });
    qc.invalidateQueries({ queryKey: ['staff-messages'] });
    toast.success(announcement ? 'Announcement sent' : 'Message sent');
    onClose();
    navigate(`/admin/messages/${out.id}`);
  });
  const set = (k) => (e) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    send.clearField(k);
  };
  return (
    <Modal
      open
      size="lg"
      onClose={() => !send.pending && onClose()}
      title={announcement ? 'New announcement' : 'New message'}
      description={
        announcement
          ? 'Goes to everyone you pick. They can’t reply, and each person confirms they’ve read it.'
          : 'Only the people you pick can see this conversation.'
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={send.pending}>
            Cancel
          </Button>
          <Button loading={send.pending} onClick={() => send.run()}>
            Send
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {send.error && !Object.keys(send.fields).length && (
          <Callout tone="danger">{send.error.message}</Callout>
        )}
        {announcement ? (
          <Select
            label="Send to"
            options={[
              { value: 'all', label: 'All staff' },
              ...(dir?.roles || []).map((r) => ({
                value: `role:${r.name}`,
                label: `Everyone with ${r.label}`,
              })),
            ]}
            value={audience}
            onChange={(e) => setAudience(e.target.value)}
            error={send.fields.audience}
          />
        ) : (
          <fieldset>
            <legend className="mb-2 text-[15px] font-medium">
              To <span className="text-muted">({to.length} picked)</span>
            </legend>
            <Input
              label="Find a colleague"
              leftIcon={Search}
              value={find}
              onChange={(e) => setFind(e.target.value)}
              placeholder="Name or role"
            />
            <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto rounded-input border border-line p-2">
              {shown.length === 0 && <li className="p-2 text-sm text-muted">No one matches.</li>}
              {shown.map((s) => (
                <li key={s.id}>
                  <label className="flex cursor-pointer items-center gap-3 rounded-input px-2 py-1.5 hover:bg-surface-2">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-primary"
                      checked={to.includes(s.id)}
                      onChange={(e) => {
                        setTo((list) =>
                          e.target.checked ? [...list, s.id] : list.filter((x) => x !== s.id),
                        );
                        send.clearField('to');
                      }}
                    />
                    <span className="flex-1 truncate">{s.name}</span>
                    <span className="truncate text-xs text-muted">{s.roles.join(', ')}</span>
                  </label>
                </li>
              ))}
            </ul>
            {send.fields.to && (
              <p role="alert" className="mt-1 text-sm text-danger">
                {send.fields.to}
              </p>
            )}
          </fieldset>
        )}
        <Input
          label="Subject"
          value={form.subject}
          maxLength={150}
          onChange={set('subject')}
          error={send.fields.subject}
          required
        />
        {!announcement && (
          <Input
            label="About a ticket (optional)"
            placeholder="TKT-123456"
            value={form.ticketReference}
            onChange={set('ticketReference')}
            error={send.fields.ticketReference}
          />
        )}
        <TextArea
          label="Message"
          rows={6}
          maxLength={5000}
          value={form.message}
          onChange={set('message')}
          error={send.fields.message}
          required
        />
      </div>
    </Modal>
  );
}

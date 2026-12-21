import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Megaphone, Plus, Send, Pencil, X, Eye, Mail, MessageSquare } from 'lucide-react';
import {
  Card,
  Button,
  Select,
  Callout,
  Badge,
  DataTable,
  Modal,
  Skeleton,
  useToast,
} from '../../../components/ui/index.js';
import { AdminPage, Tabs, Pagination, ActionModal } from '../../../components/admin/kit.jsx';
import { useCan, NoPermission } from '../../../components/admin/AdminGate.jsx';
import { api } from '../../../lib/api.js';
import { formatLagos } from '../../../lib/wallet.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';
import Composer, { segmentText } from './Composer.jsx';

const TABS = [
  { value: 'broadcasts', label: 'Broadcasts' },
  { value: 'templates', label: 'Templates' },
  { value: 'log', label: 'Delivery log' },
];

export default function Notifications() {
  useDocumentMeta('Notifications | Admin');
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.value === params.get('tab')) ? params.get('tab') : 'broadcasts';
  if (!can('notifications.broadcast')) return <NoPermission />;
  return (
    <AdminPage
      title="Notifications"
      description="Announcements to customers, the messages the platform sends, and what was delivered."
    >
      <Tabs
        label="Notification sections"
        value={tab}
        onChange={(v) => setParams(v === 'broadcasts' ? {} : { tab: v })}
        tabs={TABS}
      />
      <div role="tabpanel" aria-label={TABS.find((t) => t.value === tab).label}>
        {tab === 'broadcasts' && <Broadcasts />}
        {tab === 'templates' && <Templates />}
        {tab === 'log' && <DeliveryLog />}
      </div>
    </AdminPage>
  );
}

const B_STATUS = {
  draft: ['Draft', 'neutral'],
  scheduled: ['Scheduled', 'info'],
  sending: ['Sending', 'warning'],
  sent: ['Sent', 'success'],
  cancelled: ['Cancelled', 'neutral'],
};
const sumCounts = (o = {}) => Object.values(o).reduce((s, n) => s + n, 0);

function Broadcasts() {
  const qc = useQueryClient();
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null);
  const [action, setAction] = useState(null);
  const list = useQuery({
    queryKey: ['admin', 'broadcasts', page],
    queryFn: () => api(`/admin/broadcasts?page=${page}`),
    placeholderData: (p) => p,
    refetchInterval: (q) =>
      q.state.data?.items.some((b) => b.status === 'sending') ? 2_000 : false,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin', 'broadcasts'] });
  const sendNow = (b) =>
    setAction({
      title: `Send “${b.title}” now?`,
      body: `It goes to about ${b.recipients.toLocaleString()} customers${
        b.channels.email || b.channels.sms
          ? ` in-app${b.channels.email ? ', by email' : ''}${b.channels.sms ? ' and by SMS' : ''}`
          : ' in-app'
      }. This can’t be undone.`,
      cta: 'Send now',
      run: () => api(`/admin/broadcasts/${b.id}/send`, { method: 'POST' }),
      done: 'Sending started',
    });
  const cancel = (b) =>
    setAction({
      title: `Cancel “${b.title}”?`,
      body: 'It won’t be sent. You can create it again later.',
      cta: 'Cancel broadcast',
      tone: 'danger',
      run: () => api(`/admin/broadcasts/${b.id}/cancel`, { method: 'POST' }),
      done: 'Broadcast cancelled',
    });

  const columns = [
    {
      key: 'title',
      header: 'Broadcast',
      primary: true,
      render: (b) => (
        <span className="block min-w-0">
          <span className="block truncate font-medium">{b.title}</span>
          <span className="block truncate text-sm text-muted">{segmentText(b.segment)}</span>
        </span>
      ),
    },
    {
      key: 'kind',
      header: 'Type',
      render: (b) => (b.kind === 'service' ? 'Service notice' : 'Offer'),
    },
    {
      key: 'channels',
      header: 'Channels',
      hideOnMobile: true,
      render: (b) => (
        <span className="flex flex-wrap gap-1">
          <Badge tone="neutral">In-app</Badge>
          {b.channels.email && <Badge tone="neutral">Email</Badge>}
          {b.channels.sms && <Badge tone="neutral">SMS</Badge>}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (b) => {
        const [label, tone] = B_STATUS[b.status];
        return (
          <span className="block">
            <Badge tone={tone}>{label}</Badge>
            <span className="mt-1 block whitespace-nowrap text-xs text-muted">
              {b.status === 'scheduled'
                ? formatLagos(b.scheduledAt)
                : b.sentAt
                  ? formatLagos(b.sentAt)
                  : formatLagos(b.createdAt)}
            </span>
          </span>
        );
      },
    },
    {
      key: 'reach',
      header: 'Reach',
      align: 'right',
      render: (b) => (
        <span className="tabular-nums">
          {b.recipients.toLocaleString()}
          {['draft', 'scheduled'].includes(b.status) && (
            <span className="block text-xs text-muted">estimate</span>
          )}
          {(sumCounts(b.delivery.email) > 0 || sumCounts(b.delivery.sms) > 0) && (
            <span className="block text-xs text-muted">
              {sumCounts(b.delivery.email)} email · {sumCounts(b.delivery.sms)} SMS
              {(b.delivery.email.failed || 0) + (b.delivery.sms.failed || 0) > 0 &&
                ` · ${(b.delivery.email.failed || 0) + (b.delivery.sms.failed || 0)} failed`}
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      render: (b) =>
        ['draft', 'scheduled'].includes(b.status) ? (
          <span className="flex justify-end gap-1">
            <Button
              size="icon"
              variant="ghost"
              aria-label={`Send ${b.title} now`}
              onClick={() => sendNow(b)}
            >
              <Send className="h-4 w-4" aria-hidden />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              aria-label={`Edit ${b.title}`}
              onClick={() => setEditing(b)}
            >
              <Pencil className="h-4 w-4" aria-hidden />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              aria-label={`Cancel ${b.title}`}
              onClick={() => cancel(b)}
            >
              <X className="h-4 w-4" aria-hidden />
            </Button>
          </span>
        ) : null,
    },
  ];

  return (
    <Card padded={false} className="p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted">
          Offers only reach customers who opted in to offers by email or SMS (everyone sees them
          in-app). Service notices reach everyone in the audience. Staff accounts are never
          included.
        </p>
        <Button leftIcon={Plus} onClick={() => setEditing('new')}>
          New broadcast
        </Button>
      </div>
      {list.isError ? (
        <Callout tone="danger">{list.error.message}</Callout>
      ) : (
        <>
          <DataTable
            wide
            caption="Broadcasts"
            loading={list.isLoading}
            rows={list.data?.items || []}
            columns={columns}
            empty={{
              icon: Megaphone,
              title: 'No broadcasts yet',
              description: 'Send an announcement or an offer to a group of customers.',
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
      <Composer
        broadcast={editing === 'new' ? null : editing}
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        onSaved={(msg) => {
          toast.success(msg);
          refresh();
        }}
      />
      <ActionModal
        action={action}
        onClose={() => setAction(null)}
        onDone={(_, a) => {
          toast.success(a.done);
          refresh();
        }}
      />
    </Card>
  );
}

function Templates() {
  const [view, setView] = useState(null);
  const list = useQuery({
    queryKey: ['admin', 'message-templates'],
    queryFn: () => api('/admin/message-templates'),
    staleTime: Infinity,
  });
  if (list.isError) return <Callout tone="danger">{list.error.message}</Callout>;
  if (!list.data) return <Skeleton className="h-72" />;
  return (
    <>
      <p className="mb-4 max-w-3xl text-sm text-muted">
        The messages the platform sends automatically, shown with sample details. Wording changes go
        through a release so every message stays tested.
      </p>
      <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {list.data.items.map((t) => (
          <li key={t.key}>
            <Card className="flex h-full flex-col">
              <span className="flex items-center gap-2 text-sm text-muted">
                {t.html ? (
                  <Mail className="h-4 w-4" aria-hidden />
                ) : (
                  <MessageSquare className="h-4 w-4" aria-hidden />
                )}
                <span className="font-mono">{t.key}</span>
              </span>
              <h2 className="mt-1 font-heading text-lg font-semibold">{t.use}</h2>
              <p className="mt-2 line-clamp-3 flex-1 text-sm text-muted">{t.subject || t.text}</p>
              <Button
                className="mt-4 self-start"
                size="sm"
                variant="secondary"
                leftIcon={Eye}
                onClick={() => setView(t)}
              >
                Preview
              </Button>
            </Card>
          </li>
        ))}
      </ul>
      <Modal open={Boolean(view)} onClose={() => setView(null)} title={view?.use} size="lg">
        {view && (
          <div className="space-y-4">
            {view.subject && (
              <p className="text-[15px]">
                <span className="text-muted">Subject: </span>
                {view.subject}
              </p>
            )}
            {view.html ? (
              <iframe
                title={`${view.use} email preview`}
                srcDoc={view.html}
                sandbox=""
                className="h-[28rem] w-full rounded-xl border border-line bg-black"
              />
            ) : null}
            <div>
              <p className="mb-1 text-sm text-muted">
                {view.html ? 'Plain-text version' : 'SMS text'}
              </p>
              <p className="whitespace-pre-wrap rounded-xl border border-line bg-surface-2 p-3 text-sm">
                {view.text}
              </p>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

const LOG_STATUS = {
  sent: ['Sent', 'success'],
  failed: ['Failed', 'danger'],
  captured: ['Captured (test)', 'info'],
  logged: ['Logged only', 'neutral'],
};

function DeliveryLog() {
  const [channel, setChannel] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const qs = new URLSearchParams(
    Object.entries({ channel, status, page }).filter(([, v]) => v),
  ).toString();
  const list = useQuery({
    queryKey: ['admin', 'message-log', qs],
    queryFn: () => api(`/admin/message-log?${qs}`),
    placeholderData: (p) => p,
  });
  const day = list.data?.last24h || [];
  const count = (ch, st) =>
    day
      .filter((d) => d.channel === ch && (!st || d.status === st))
      .reduce((s, d) => s + d.count, 0);
  return (
    <Card padded={false} className="p-4">
      {list.data && (
        <p className="mb-4 text-sm text-muted">
          Last 24 hours: {count('email').toLocaleString()} emails ({count('email', 'failed')}{' '}
          failed), {count('sms').toLocaleString()} SMS ({count('sms', 'failed')} failed). Recipients
          are masked and message content is never stored.
        </p>
      )}
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Select
          className="w-40"
          label="Channel"
          options={[
            { value: '', label: 'Email and SMS' },
            { value: 'email', label: 'Email' },
            { value: 'sms', label: 'SMS' },
          ]}
          value={channel}
          onChange={(e) => {
            setPage(1);
            setChannel(e.target.value);
          }}
        />
        <Select
          className="w-44"
          label="Result"
          options={[
            { value: '', label: 'Any result' },
            ...Object.entries(LOG_STATUS).map(([value, [label]]) => ({ value, label })),
          ]}
          value={status}
          onChange={(e) => {
            setPage(1);
            setStatus(e.target.value);
          }}
        />
      </div>
      {list.isError ? (
        <Callout tone="danger">{list.error.message}</Callout>
      ) : (
        <>
          <DataTable
            caption="Message delivery log"
            loading={list.isLoading}
            rows={list.data?.items || []}
            empty={{
              title: 'Nothing sent yet',
              description: 'Emails and SMS show here as they go out.',
            }}
            columns={[
              {
                key: 'recipient',
                header: 'To',
                primary: true,
                render: (m) => (
                  <span className="block min-w-0">
                    <span className="block truncate font-mono text-sm">{m.recipient}</span>
                    <span className="block truncate text-xs text-muted">
                      {m.channel === 'email' ? 'Email' : 'SMS'} · {m.template}
                      {m.broadcast && ` · ${m.broadcast.title}`}
                    </span>
                  </span>
                ),
              },
              {
                key: 'status',
                header: 'Result',
                render: (m) => {
                  const [label, tone] = LOG_STATUS[m.status];
                  return (
                    <span className="block">
                      <Badge tone={tone}>{label}</Badge>
                      {m.error && <span className="mt-1 block text-xs text-muted">{m.error}</span>}
                    </span>
                  );
                },
              },
              {
                key: 'at',
                header: 'When',
                render: (m) => (
                  <span className="whitespace-nowrap">{formatLagos(m.createdAt)}</span>
                ),
              },
            ]}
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
  );
}

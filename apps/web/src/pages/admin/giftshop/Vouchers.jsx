import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Ticket } from 'lucide-react';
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
import { ActionModal, Pagination, TextArea, useDebounced } from '../../../components/admin/kit.jsx';
import { useCan } from '../../../components/admin/AdminGate.jsx';
import { api } from '../../../lib/api.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { formatDay } from '../../../lib/careers.js';

const STATUS = {
  pending: ['Waiting for approval', 'warning'],
  approved: ['Sent', 'success'],
  rejected: ['Rejected', 'danger'],
  cancelled: ['Withdrawn', 'neutral'],
};
const AUDIENCES = [
  { value: 'joined', label: 'Customers who joined between two dates' },
  { value: 'all', label: 'All customers' },
  { value: 'list', label: 'A list of customers (emails or phone numbers)' },
];
const inDays = (n) =>
  new Date(Date.now() + n * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
const year = new Date().getFullYear();
const EMPTY = {
  title: '',
  message: '',
  points: '500',
  type: 'joined',
  from: `${year}-01-01`,
  to: `${year}-12-31`,
  contacts: '',
  claimBy: inDays(30),
};

function audienceOf(f, excluded = new Set()) {
  if (f.type === 'all') return { type: 'all' };
  if (f.type === 'list') return { type: 'list', contacts: f.contacts };
  return {
    type: 'joined',
    from: f.from,
    to: f.to,
    ...(excluded.size ? { exclude: [...excluded] } : {}),
  };
}

export const dateOf = (iso) =>
  iso
    ? new Date(iso).toLocaleDateString('en-NG', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'Africa/Lagos',
      })
    : '—';

/** The customers who joined in the dates, each ticked: untick anyone to leave them out. */
function PickCustomers({ preview, excluded, setExcluded }) {
  const list = preview.customers;
  const allOn = excluded.size === 0;
  const toggle = (id) => {
    const next = new Set(excluded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setExcluded(next);
  };
  if (!list.length) return null;
  return (
    <fieldset className="rounded-input border border-line">
      <legend className="sr-only">Customers who joined in these dates</legend>
      <label className="flex items-center gap-3 border-b border-line px-3 py-2 text-sm font-medium">
        <input
          type="checkbox"
          className="h-5 w-5 accent-primary"
          checked={allOn}
          onChange={() => setExcluded(allOn ? new Set(list.map((c) => c.id)) : new Set())}
        />
        Select all ({preview.matched.toLocaleString()} active customers)
      </label>
      <ul className="max-h-72 divide-y divide-line overflow-y-auto" aria-label="Customers">
        {list.map((c) => (
          <li key={c.id}>
            <label className="flex cursor-pointer items-start gap-3 px-3 py-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 h-5 w-5 shrink-0 accent-primary"
                checked={!excluded.has(c.id)}
                onChange={() => toggle(c.id)}
                aria-label={`Send to ${c.name}`}
              />
              <span className="min-w-0">
                <span className="block font-medium [overflow-wrap:anywhere]">{c.name}</span>
                <span className="block text-muted [overflow-wrap:anywhere]">
                  {c.email}
                  {c.phone ? ` · ${c.phone}` : ''} · joined {dateOf(c.joinedAt)}
                </span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {preview.matched > list.length && (
        <p className="border-t border-line px-3 py-2 text-xs text-muted">
          Showing the first {list.length.toLocaleString()}. The other{' '}
          {(preview.matched - list.length).toLocaleString()} are included.
        </p>
      )}
    </fieldset>
  );
}

function NewVoucher({ open, onClose, onSaved }) {
  const [f, setF] = useState(EMPTY);
  const [preview, setPreview] = useState(null);
  const [excluded, setExcluded] = useState(new Set());
  const set = (k) => (e) => {
    setF({ ...f, [k]: e.target.value });
    if (['type', 'from', 'to', 'contacts'].includes(k)) {
      setPreview(null);
      setExcluded(new Set());
    }
  };
  const willGet = preview
    ? preview.matched != null
      ? preview.matched - excluded.size
      : preview.recipients
    : 0;
  const check = useSubmit(async () => {
    setPreview(
      await api('/admin/gift-vouchers/preview', {
        method: 'POST',
        body: { audience: audienceOf(f) },
      }),
    );
  });
  const save = useSubmit(async () => {
    const out = await api('/admin/gift-vouchers', {
      method: 'POST',
      body: {
        title: f.title,
        message: f.message,
        points: Number(f.points),
        audience: audienceOf(f, excluded),
        claimBy: f.claimBy,
      },
    });
    setF(EMPTY);
    setPreview(null);
    setExcluded(new Set());
    onSaved(out);
    onClose();
  });
  const err = { ...check.fields, ...save.fields };
  return (
    <Modal
      open={open}
      onClose={() => !save.pending && onClose()}
      title="Send a gift voucher"
      description="Gift points for many customers at once. Another admin approves it before anyone receives it; each customer then claims their own points in the gift shop."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.pending}>
            Cancel
          </Button>
          <Button loading={save.pending} onClick={() => save.run()}>
            Send for approval
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {save.error && !Object.keys(save.fields).length && (
          <Callout tone="danger">{save.error.message}</Callout>
        )}
        <Input
          label="Title"
          required
          maxLength={80}
          value={f.title}
          error={err.title}
          placeholder="Thank you for being with us in 2026"
          onChange={set('title')}
        />
        <TextArea
          label="Message"
          rows={2}
          maxLength={500}
          value={f.message}
          error={err.message}
          hint="Optional. Shown to customers with the voucher."
          onChange={set('message')}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Gift points each"
            required
            type="number"
            inputMode="numeric"
            min={1}
            value={f.points}
            error={err.points}
            hint="Points are spent only in the gift shop."
            onChange={set('points')}
          />
          <Input
            label="Claim by"
            required
            type="date"
            min={inDays(0)}
            value={f.claimBy}
            error={err.claimBy}
            hint="Unclaimed vouchers lapse after this day."
            onChange={set('claimBy')}
          />
        </div>
        <Select label="Who gets it" options={AUDIENCES} value={f.type} onChange={set('type')} />
        {f.type === 'joined' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Joined from"
              type="date"
              value={f.from}
              error={err['audience.from']}
              onChange={set('from')}
            />
            <Input
              label="Joined to"
              type="date"
              value={f.to}
              error={err['audience.to']}
              onChange={set('to')}
            />
          </div>
        )}
        {f.type === 'list' && (
          <TextArea
            label="Emails or phone numbers"
            rows={5}
            value={f.contacts}
            error={err['audience.contacts']}
            hint="One per line, or separated by commas."
            onChange={set('contacts')}
          />
        )}
        <div className="flex flex-wrap items-center gap-3 rounded-input border border-line p-3">
          <Button variant="secondary" size="sm" loading={check.pending} onClick={() => check.run()}>
            {f.type === 'joined' ? 'Show customers' : 'Count customers'}
          </Button>
          <p className="text-sm text-muted" aria-live="polite" data-testid="voucher-preview">
            {check.error && !preview
              ? check.error.message
              : preview
                ? `${willGet.toLocaleString()} ${willGet === 1 ? 'customer' : 'customers'} would get it${
                    preview.unmatched?.length
                      ? `. Not found: ${preview.unmatched.slice(0, 5).join(', ')}${preview.unmatched.length > 5 ? ` and ${preview.unmatched.length - 5} more` : ''}`
                      : ''
                  }.`
                : 'Staff accounts are never included.'}
          </p>
        </div>
        {preview?.customers && (
          <PickCustomers preview={preview} excluded={excluded} setExcluded={setExcluded} />
        )}
        {err.audience && <Callout tone="danger">{err.audience}</Callout>}
      </div>
    </Modal>
  );
}

const RECIPIENT = {
  sending: ['Sending', 'neutral'],
  received: ['Received, not claimed', 'info'],
  claimed: ['Claimed', 'success'],
  used: ['Claimed and used', 'success'],
  expired: ['Expired, not claimed', 'warning'],
};
const FILTERS = [
  { value: 'all', label: 'Everyone' },
  { value: 'waiting', label: 'Not claimed yet' },
  { value: 'claimed', label: 'Claimed' },
  { value: 'used', label: 'Used' },
  { value: 'expired', label: 'Expired' },
];

/** Who a voucher went to: sent, received (told in the app), claimed and used. */
function Recipients({ voucher, onClose }) {
  const [status, setStatus] = useState('all');
  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const [page, setPage] = useState(1);
  const r = useQuery({
    queryKey: ['admin', 'gift-vouchers', voucher?.id, 'recipients', status, q, page],
    queryFn: () =>
      api(
        `/admin/gift-vouchers/${voucher.id}/recipients?${new URLSearchParams({ status, page: String(page), ...(q && { q }) })}`,
      ),
    enabled: Boolean(voucher),
    placeholderData: (p) => p,
  });
  const s = r.data?.summary;
  return (
    <Modal
      open={Boolean(voucher)}
      onClose={onClose}
      size="lg"
      title={voucher ? `Recipients: ${voucher.title}` : 'Recipients'}
      description="Received means the customer was told in the app. Used means they have claimed a gift with their points since claiming the voucher."
    >
      <div className="space-y-4">
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-5" data-testid="voucher-summary">
          {[
            ['Sent', s?.sent],
            ['Received', s?.received],
            ['Claimed', s?.claimed],
            ['Used', s?.used],
            ['Expired', s?.expired],
          ].map(([k, v]) => (
            <div key={k} className="rounded-input border border-line p-3">
              <dt className="text-xs text-muted">{k}</dt>
              <dd className="font-heading text-xl font-bold">
                {v == null ? '…' : v.toLocaleString()}
              </dd>
            </div>
          ))}
        </dl>
        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            label="Show"
            options={FILTERS}
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          />
          <Input
            label="Search"
            type="search"
            placeholder="Name, email or phone"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
        {r.isError && <Callout tone="danger">{r.error.message}</Callout>}
        {!r.data ? (
          <Skeleton className="h-40" />
        ) : r.data.items.length === 0 ? (
          <p className="text-muted">No one here.</p>
        ) : (
          <ul
            className="divide-y divide-line rounded-input border border-line"
            aria-label="Recipients"
          >
            {r.data.items.map((c) => {
              const [label, tone] = RECIPIENT[c.status];
              return (
                <li key={c.userId} className="flex flex-wrap items-start justify-between gap-2 p-3">
                  <span className="min-w-0 text-sm">
                    <span className="block font-medium [overflow-wrap:anywhere]">{c.name}</span>
                    <span className="block text-muted [overflow-wrap:anywhere]">
                      {c.email}
                      {c.phone ? ` · ${c.phone}` : ''}
                    </span>
                    <span className="block text-xs text-muted">
                      Sent {dateOf(c.sentAt)}
                      {c.claimedAt ? ` · claimed ${dateOf(c.claimedAt)}` : ''}
                      {c.usedAt ? ` · used ${dateOf(c.usedAt)}` : ''}
                    </span>
                  </span>
                  <Badge tone={tone}>{label}</Badge>
                </li>
              );
            })}
          </ul>
        )}
        {r.data && <Pagination page={page} pageSize={50} total={r.data.total} onPage={setPage} />}
      </div>
    </Modal>
  );
}

/** Admin › Gift shop › Vouchers: send gift points to many customers, with a second approval. */
export default function Vouchers() {
  const can = useCan();
  const qc = useQueryClient();
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [action, setAction] = useState(null);
  const [viewing, setViewing] = useState(null);
  const q = useQuery({
    queryKey: ['admin', 'gift-vouchers'],
    queryFn: () => api('/admin/gift-vouchers'),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin', 'gift-vouchers'] });
  const items = q.data?.items || [];
  const canSend = can('vouchers.send');
  const canApprove = can('vouchers.approve');
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-[15px] text-muted">
          Send gift points to many customers at once, for example everyone who joined this year.
          Each send needs a second admin’s approval.
        </p>
        {canSend && (
          <Button leftIcon={Plus} onClick={() => setCreating(true)}>
            Send a voucher
          </Button>
        )}
      </div>
      {q.isError && <Callout tone="danger">We couldn’t load the vouchers.</Callout>}
      {!q.data ? (
        <Skeleton className="h-48" />
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            icon={Ticket}
            title="No vouchers yet"
            description="Vouchers you send appear here with how many customers have claimed them."
          />
        </Card>
      ) : (
        <Card padded={false}>
          <ul className="divide-y divide-line" aria-label="Vouchers">
            {items.map((v) => {
              const [label, tone] = STATUS[v.status] || [v.status, 'neutral'];
              return (
                <li key={v.id} className="flex flex-wrap items-start gap-3 p-4">
                  {/* The text keeps a readable width; on a phone the buttons drop below it. */}
                  <div className="min-w-0 flex-1 basis-56">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={tone}>{label}</Badge>
                      <Badge tone="info">{v.points.toLocaleString()} points</Badge>
                    </div>
                    <p className="mt-2 font-medium [overflow-wrap:anywhere]">{v.title}</p>
                    <p className="mt-1 text-sm text-muted">
                      {v.audienceLabel} · claim by {formatDay(v.claimBy)}
                    </p>
                    <p className="mt-1 text-sm text-muted">
                      {v.status === 'approved'
                        ? `${v.claimed.toLocaleString()} of ${v.recipients.toLocaleString()} claimed`
                        : `About ${v.recipients.toLocaleString()} customer${v.recipients === 1 ? '' : 's'}`}
                      {v.createdBy ? ` · by ${v.createdBy}` : ''}
                      {v.approvedBy && v.status === 'approved'
                        ? `, approved by ${v.approvedBy}`
                        : ''}
                      {v.approvedBy && v.status === 'rejected'
                        ? `, rejected by ${v.approvedBy}`
                        : ''}
                    </p>
                    {v.note && <p className="mt-1 text-sm text-muted">Note: {v.note}</p>}
                  </div>
                  {v.status === 'approved' && (
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label={`Recipients of ${v.title}`}
                      onClick={() => setViewing(v)}
                    >
                      Recipients
                    </Button>
                  )}
                  {v.status === 'pending' && (
                    <div className="flex flex-wrap items-center gap-2 sm:max-w-56 sm:justify-end">
                      {canApprove && !v.mine && (
                        <Button
                          size="sm"
                          onClick={() =>
                            setAction({
                              title: 'Approve this voucher?',
                              body: `${v.title}: ${v.points.toLocaleString()} gift points each to the customers who match now (about ${v.recipients.toLocaleString()}). They’re told straight away and can claim until ${formatDay(v.claimBy)}.`,
                              cta: 'Approve and send',
                              done: 'Voucher sent',
                              run: () =>
                                api(`/admin/gift-vouchers/${v.id}/approve`, { method: 'POST' }),
                            })
                          }
                        >
                          Approve
                        </Button>
                      )}
                      {(v.mine || canApprove) && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            setAction({
                              title: v.mine ? 'Withdraw this voucher?' : 'Reject this voucher?',
                              body: v.title,
                              cta: v.mine ? 'Withdraw' : 'Reject',
                              tone: 'danger',
                              reason: 'required',
                              done: v.mine ? 'Voucher withdrawn' : 'Voucher rejected',
                              run: (note) =>
                                api(`/admin/gift-vouchers/${v.id}/reject`, {
                                  method: 'POST',
                                  body: { note },
                                }),
                            })
                          }
                        >
                          {v.mine ? 'Withdraw' : 'Reject'}
                        </Button>
                      )}
                      {v.mine && (
                        <p className="w-full text-xs text-muted sm:text-right">
                          Another admin must approve it.
                        </p>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      <NewVoucher
        open={creating}
        onClose={() => setCreating(false)}
        onSaved={() => {
          refresh();
          toast.success('Sent for approval');
        }}
      />
      <Recipients voucher={viewing} onClose={() => setViewing(null)} />
      <ActionModal
        action={action}
        onClose={() => setAction(null)}
        onDone={(_out, a) => {
          refresh();
          toast.success(a.done);
        }}
      />
    </div>
  );
}

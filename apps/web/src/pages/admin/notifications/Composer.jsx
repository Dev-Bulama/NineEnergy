import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Users, Bell } from 'lucide-react';
import { Button, Input, Select, Modal, Callout, Toggle } from '../../../components/ui/index.js';
import {
  TextArea,
  useDebounced,
  toLagosInput,
  fromLagosInput,
  toKobo,
  fromKobo,
} from '../../../components/admin/kit.jsx';
import { api } from '../../../lib/api.js';
import { useSubmit } from '../../../lib/useSubmit.js';

const AUDIENCES = [
  { value: 'all', label: 'All customers' },
  { value: 'active_30d', label: 'Bought in the last 30 days' },
  { value: 'inactive_30d', label: 'No purchase in 30 days' },
  { value: 'new_7d', label: 'Joined in the last 7 days' },
];

export function segmentText(s = {}) {
  const parts = [AUDIENCES.find((a) => a.value === (s.audience || 'all'))?.label];
  if (s.kycTier) parts.push(`KYC tier ${s.kycTier}`);
  if (s.tier) parts.push(`${s.tier.charAt(0).toUpperCase()}${s.tier.slice(1)}s`);
  if (s.minBalance != null) parts.push(`balance ≥ ₦${(s.minBalance / 100).toLocaleString()}`);
  return parts.join(' · ');
}

const blank = {
  title: '',
  body: '',
  link: '',
  kind: 'offer',
  audience: 'all',
  kycTier: '',
  tier: '',
  minBalance: '',
  email: false,
  sms: false,
  when: 'draft',
  scheduledAt: '',
};
const fromBroadcast = (b) =>
  b
    ? {
        title: b.title,
        body: b.body,
        link: b.link || '',
        kind: b.kind,
        audience: b.segment.audience || 'all',
        kycTier: b.segment.kycTier ? String(b.segment.kycTier) : '',
        tier: b.segment.tier || '',
        minBalance: fromKobo(b.segment.minBalance),
        email: Boolean(b.channels.email),
        sms: Boolean(b.channels.sms),
        when: b.status === 'scheduled' ? 'schedule' : 'draft',
        scheduledAt: toLagosInput(b.scheduledAt),
      }
    : blank;

/** Create or edit a broadcast: message, audience, channels, and when. */
export default function Composer({ broadcast, open, onClose, onSaved }) {
  const [f, setF] = useState(blank);
  const [loadedFor, setLoadedFor] = useState(undefined);
  const key = open ? (broadcast?.id ?? 'new') : undefined;
  if (key !== loadedFor) {
    setLoadedFor(key);
    setF(fromBroadcast(broadcast));
  }
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e?.target ? e.target.value : e }));
  const segment = {
    audience: f.audience,
    kycTier: f.kycTier ? Number(f.kycTier) : null,
    tier: f.tier || null,
    minBalance: toKobo(f.minBalance),
  };
  const segKey = useDebounced(JSON.stringify(segment), 300);
  const reach = useQuery({
    queryKey: ['admin', 'broadcasts', 'preview', segKey],
    queryFn: () =>
      api('/admin/broadcasts/preview', { method: 'POST', body: { segment: JSON.parse(segKey) } }),
    enabled: open,
    placeholderData: (p) => p,
  });
  const submit = useSubmit(async (sendNow) => {
    const body = {
      title: f.title.trim(),
      body: f.body.trim(),
      link: f.link.trim() || null,
      kind: f.kind,
      segment,
      channels: { email: f.email, sms: f.sms },
      scheduledAt: f.when === 'schedule' ? fromLagosInput(f.scheduledAt) : null,
    };
    const saved = broadcast
      ? await api(`/admin/broadcasts/${broadcast.id}`, { method: 'PATCH', body })
      : await api('/admin/broadcasts', { method: 'POST', body });
    if (sendNow) await api(`/admin/broadcasts/${saved.id}/send`, { method: 'POST' });
    onSaved(
      sendNow
        ? 'Sending started'
        : saved.status === 'scheduled'
          ? 'Broadcast scheduled'
          : 'Draft saved',
    );
    onClose();
  });
  const fe = submit.fields;
  const valid =
    f.title.trim().length >= 3 &&
    f.body.trim().length >= 3 &&
    (f.when !== 'schedule' || f.scheduledAt);
  const n = reach.data?.recipients;
  return (
    <Modal
      open={open}
      onClose={() => !submit.pending && onClose()}
      title={broadcast ? 'Edit broadcast' : 'New broadcast'}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submit.pending}>
            Cancel
          </Button>
          {f.when === 'draft' && (
            <Button
              variant="secondary"
              onClick={() => submit.run(false)}
              loading={submit.pending}
              disabled={!valid}
            >
              Save draft
            </Button>
          )}
          <Button
            onClick={() => submit.run(f.when === 'draft')}
            loading={submit.pending}
            disabled={!valid || n === 0}
          >
            {f.when === 'schedule' ? 'Schedule' : 'Send now'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {submit.error && !Object.keys(fe).length && (
          <Callout tone="danger">{submit.error.message}</Callout>
        )}
        <Select
          label="Type"
          options={[
            { value: 'offer', label: 'Offer or news (follows customers’ preferences)' },
            { value: 'service', label: 'Service notice (goes to everyone selected)' },
          ]}
          value={f.kind}
          onChange={set('kind')}
        />
        <Input
          label="Title"
          required
          maxLength={150}
          value={f.title}
          onChange={set('title')}
          error={fe.title}
        />
        <TextArea
          label="Message"
          required
          rows={3}
          maxLength={500}
          value={f.body}
          onChange={set('body')}
          hint={`${f.body.length}/500. SMS uses the first 160 characters or so.`}
          error={fe.body}
        />
        <Input
          label="Link in the app (optional)"
          placeholder="/app/buy/data"
          value={f.link}
          onChange={set('link')}
          error={fe.link}
        />
        <fieldset className="space-y-4 rounded-xl border border-line p-4">
          <legend className="px-1 text-[15px] font-medium">Audience</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Select
              label="Customers"
              options={AUDIENCES}
              value={f.audience}
              onChange={set('audience')}
            />
            <Select
              label="KYC tier"
              options={[
                { value: '', label: 'Any tier' },
                { value: '1', label: 'Tier 1' },
                { value: '2', label: 'Tier 2' },
                { value: '3', label: 'Tier 3' },
              ]}
              value={f.kycTier}
              onChange={set('kycTier')}
            />
            <Select
              label="Account type"
              options={[
                { value: '', label: 'Any type' },
                { value: 'customer', label: 'Customers' },
                { value: 'agent', label: 'Agents' },
                { value: 'reseller', label: 'Resellers' },
              ]}
              value={f.tier}
              onChange={set('tier')}
            />
            <Input
              label="Wallet balance at least (₦)"
              type="number"
              inputMode="decimal"
              min="0"
              value={f.minBalance}
              onChange={set('minBalance')}
            />
          </div>
          <p className="flex items-center gap-2 text-[15px]" aria-live="polite">
            <Users className="h-4 w-4 text-muted" aria-hidden />
            {n == null ? 'Counting…' : `${n.toLocaleString()} customers match`}
          </p>
        </fieldset>
        <fieldset className="space-y-3 rounded-xl border border-line p-4">
          <legend className="px-1 text-[15px] font-medium">Channels</legend>
          <p className="flex items-center gap-2 text-sm text-muted">
            <Bell className="h-4 w-4" aria-hidden /> In-app notification is always sent.
          </p>
          <label className="flex items-center justify-between gap-3 text-[15px]">
            Email
            <Toggle checked={f.email} onChange={set('email')} label="Also send by email" />
          </label>
          <label className="flex items-center justify-between gap-3 text-[15px]">
            SMS (charged per message)
            <Toggle checked={f.sms} onChange={set('sms')} label="Also send by SMS" />
          </label>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <Select
            label="When"
            options={[
              { value: 'draft', label: 'Now (or save as a draft)' },
              { value: 'schedule', label: 'At a set time' },
            ]}
            value={f.when}
            onChange={set('when')}
          />
          {f.when === 'schedule' && (
            <Input
              label="Send at (Lagos time)"
              type="datetime-local"
              required
              value={f.scheduledAt}
              onChange={set('scheduledAt')}
              error={fe.scheduledAt}
            />
          )}
        </div>
      </div>
    </Modal>
  );
}

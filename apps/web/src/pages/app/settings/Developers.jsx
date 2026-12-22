import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookOpen,
  Check,
  Copy,
  KeyRound,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  Webhook,
} from 'lucide-react';
import {
  Badge,
  Button,
  Callout,
  Card,
  Input,
  Modal,
  Select,
  Skeleton,
  StatusBadge,
  Toggle,
  useToast,
} from '../../../components/ui/index.js';
import { api } from '../../../lib/api.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { formatLagos } from '../../../lib/wallet.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';

const KEY = ['developer'];
const TIER_LABEL = { customer: 'Customer', agent: 'Agent', reseller: 'Reseller' };
const VOLUMES = [
  ['under_500k', 'Under ₦500,000'],
  ['500k_2m', '₦500,000 – ₦2 million'],
  ['2m_10m', '₦2 million – ₦10 million'],
  ['over_10m', 'Over ₦10 million'],
];
const SCOPES = [
  ['read', 'Read', 'Balance, services, prices and your orders'],
  ['purchase', 'Buy', 'Place orders paid from your wallet'],
];
const EVENT_LABEL = {
  'transaction.successful': 'Order delivered',
  'transaction.failed': 'Order failed (refunded)',
  'transaction.reversed': 'Order reversed (refunded)',
  ping: 'Test',
};
const fieldsFor = (fields, name) =>
  Object.entries(fields || {}).find(([k]) => k === name || k.startsWith(`${name}.`))?.[1];

function CopyField({ label, value }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Couldn’t copy. Select the text and copy it instead.');
    }
  };
  return (
    <div>
      <p className="mb-1.5 text-sm font-medium">{label}</p>
      <div className="flex items-stretch gap-2">
        <code className="min-w-0 flex-1 break-all rounded-input border border-line bg-surface-2 px-3 py-2.5 font-mono text-sm">
          {value}
        </code>
        <Button
          variant="secondary"
          leftIcon={copied ? Check : Copy}
          onClick={copy}
          aria-label={`Copy ${label.toLowerCase()}`}
        >
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
    </div>
  );
}

function SecretModal({ secret, onClose }) {
  return (
    <Modal
      open={Boolean(secret)}
      onClose={onClose}
      title={secret?.title}
      footer={<Button onClick={onClose}>I’ve saved it</Button>}
    >
      {secret && (
        <div className="space-y-4">
          <Callout tone="warning">
            Copy it now and keep it somewhere safe. For your security we won’t show it again.
          </Callout>
          <CopyField label={secret.label} value={secret.value} />
        </div>
      )}
    </Modal>
  );
}

// ── Upgrade request (customers) ─────────────────────────────────────────────────────
function UpgradeCard({ request }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({ tier: 'agent', businessName: '', monthlyVolume: '', useCase: '' });
  const send = useSubmit(async () => {
    await api('/me/tier-request', {
      method: 'POST',
      body: {
        tier: f.tier,
        businessName: f.businessName,
        monthlyVolume: f.monthlyVolume || null,
        useCase: f.useCase || null,
      },
    });
    await qc.invalidateQueries({ queryKey: KEY });
    toast.success('Request sent. We’ll let you know when it’s reviewed.');
  });
  const cancel = useSubmit(async () => {
    await api('/me/tier-request', { method: 'DELETE' });
    await qc.invalidateQueries({ queryKey: KEY });
  });

  if (request?.status === 'pending')
    return (
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-heading text-xl font-semibold">Upgrade request</h2>
          <Badge tone="warning">Waiting for review</Badge>
        </div>
        <p className="text-muted">
          You asked to become {request.tier === 'agent' ? 'an agent' : 'a reseller'} for{' '}
          <strong className="text-white">{request.businessName}</strong> on{' '}
          {formatLagos(request.createdAt)}. We usually reply within two working days.
        </p>
        <Button variant="secondary" loading={cancel.pending} onClick={() => cancel.run()}>
          Cancel request
        </Button>
      </Card>
    );

  return (
    <Card className="space-y-5">
      <div>
        <h2 className="font-heading text-xl font-semibold">Become an agent or reseller</h2>
        <p className="mt-1 text-muted">
          Sell airtime, data, electricity and TV to your own customers. You get lower prices and API
          keys to connect your website, app or POS.
        </p>
      </div>
      {request?.status === 'rejected' && (
        <Callout tone="danger" title="Your last request was declined">
          {request.reviewNote || 'You can update your details and ask again.'}
        </Callout>
      )}
      <form
        className="grid gap-4 sm:grid-cols-2"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          send.run();
        }}
      >
        {send.error && !Object.keys(send.fields).length && (
          <Callout tone="danger" className="sm:col-span-2">
            {send.error.message}
          </Callout>
        )}
        <Select
          label="I want to be"
          value={f.tier}
          onChange={(e) => setF({ ...f, tier: e.target.value })}
          options={[
            { value: 'agent', label: 'An agent (shop, kiosk or POS)' },
            { value: 'reseller', label: 'A reseller (website, app or API)' },
          ]}
        />
        <Input
          label="Business name"
          required
          value={f.businessName}
          error={send.fields.businessName}
          onChange={(e) => setF({ ...f, businessName: e.target.value })}
        />
        <Select
          label="Expected monthly sales (optional)"
          value={f.monthlyVolume}
          placeholder="Choose one"
          onChange={(e) => setF({ ...f, monthlyVolume: e.target.value })}
          options={VOLUMES.map(([value, label]) => ({ value, label }))}
        />
        <Input
          label="How will you use it? (optional)"
          value={f.useCase}
          maxLength={500}
          error={send.fields.useCase}
          onChange={(e) => setF({ ...f, useCase: e.target.value })}
        />
        <div className="sm:col-span-2">
          <Button type="submit" loading={send.pending}>
            Send request
          </Button>
        </div>
      </form>
    </Card>
  );
}

// ── API keys ─────────────────────────────────────────────────────────────────────────
function NewKeyModal({ open, onClose, onCreated }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ name: '', scopes: ['read', 'purchase'], ips: '' });
  const create = useSubmit(async () => {
    const out = await api('/me/api-keys', {
      method: 'POST',
      body: {
        name: f.name,
        scopes: f.scopes,
        ipAllowlist: f.ips
          .split(/[\s,]+/)
          .map((s) => s.trim())
          .filter(Boolean),
      },
    });
    await qc.invalidateQueries({ queryKey: KEY });
    setF({ name: '', scopes: ['read', 'purchase'], ips: '' });
    onCreated(out.secret);
  });
  const toggle = (s) =>
    setF({
      ...f,
      scopes: f.scopes.includes(s) ? f.scopes.filter((x) => x !== s) : [...f.scopes, s],
    });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create an API key"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="new-key" loading={create.pending}>
            Create key
          </Button>
        </>
      }
    >
      <form
        id="new-key"
        className="space-y-5"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          create.run();
        }}
      >
        {create.error && !Object.keys(create.fields).length && (
          <Callout tone="danger">{create.error.message}</Callout>
        )}
        <Input
          label="Name"
          placeholder="e.g. Shop website"
          required
          value={f.name}
          error={create.fields.name}
          onChange={(e) => setF({ ...f, name: e.target.value })}
        />
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Permissions</legend>
          <div className="space-y-2">
            {SCOPES.map(([s, label, help]) => (
              <label
                key={s}
                className="flex cursor-pointer items-start gap-3 rounded-input border border-line p-3 hover:border-primary/60"
              >
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 accent-[#FFC107]"
                  checked={f.scopes.includes(s)}
                  onChange={() => toggle(s)}
                />
                <span>
                  <span className="block font-medium">{label}</span>
                  <span className="block text-sm text-muted">{help}</span>
                </span>
              </label>
            ))}
          </div>
          {fieldsFor(create.fields, 'scopes') && (
            <p className="mt-1.5 text-sm text-danger">{fieldsFor(create.fields, 'scopes')}</p>
          )}
        </fieldset>
        <Input
          label="Allowed IP addresses (optional)"
          placeholder="e.g. 102.89.12.4, 41.58.0.0/16"
          hint="Only requests from these addresses or ranges will work. Leave empty to allow any."
          value={f.ips}
          error={fieldsFor(create.fields, 'ipAllowlist')}
          onChange={(e) => setF({ ...f, ips: e.target.value })}
        />
      </form>
    </Modal>
  );
}

function KeysCard({ keys, apiEnabled, onSecret }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState(null);
  const revoke = useSubmit(async () => {
    await api(`/me/api-keys/${revoking.id}`, { method: 'DELETE' });
    await qc.invalidateQueries({ queryKey: KEY });
    setRevoking(null);
    toast.success('Key revoked. Apps using it stop working straight away.');
  });
  const active = keys.filter((k) => !k.revokedAt);
  const revoked = keys.filter((k) => k.revokedAt);
  return (
    <Card padded={false}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4 sm:px-5">
        <div className="flex items-center gap-3">
          <KeyRound className="h-5 w-5 text-primary" aria-hidden />
          <h2 className="font-heading text-xl font-semibold">API keys</h2>
        </div>
        <Button size="sm" leftIcon={Plus} onClick={() => setCreating(true)} disabled={!apiEnabled}>
          Create key
        </Button>
      </div>
      {active.length === 0 && (
        <p className="p-4 text-muted sm:px-5">No active keys. Create one to start using the API.</p>
      )}
      <ul className="divide-y divide-line">
        {[...active, ...revoked].map((k) => (
          <li key={k.id} className="flex flex-wrap items-center gap-3 p-4 sm:px-5">
            <div className="min-w-0 flex-1 space-y-1">
              <p className="flex flex-wrap items-center gap-2 font-heading font-semibold">
                {k.name}
                {k.revokedAt ? (
                  <Badge tone="neutral">Revoked</Badge>
                ) : (
                  k.scopes.map((s) => (
                    <Badge key={s} tone="info">
                      {s === 'purchase' ? 'Buy' : 'Read'}
                    </Badge>
                  ))
                )}
              </p>
              <p className="break-all font-mono text-sm text-muted">
                {k.prefix}…{k.last4}
              </p>
              <p className="text-sm text-muted">
                {k.ipAllowlist.length ? `Only from ${k.ipAllowlist.join(', ')}` : 'Any IP address'}
                {' · '}
                {k.lastUsedAt ? `Last used ${formatLagos(k.lastUsedAt)}` : 'Never used'}
              </p>
            </div>
            {!k.revokedAt && (
              <Button
                size="sm"
                variant="ghost"
                leftIcon={Trash2}
                onClick={() => setRevoking(k)}
                aria-label={`Revoke ${k.name}`}
              >
                Revoke
              </Button>
            )}
          </li>
        ))}
      </ul>
      <NewKeyModal
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(secret) => {
          setCreating(false);
          onSecret({ title: 'Your new API key', label: 'API key', value: secret });
        }}
      />
      <Modal
        open={Boolean(revoking)}
        onClose={() => setRevoking(null)}
        title={`Revoke “${revoking?.name}”?`}
        description="Anything using this key stops working straight away. This can’t be undone."
        footer={
          <>
            <Button variant="ghost" onClick={() => setRevoking(null)}>
              Keep it
            </Button>
            <Button variant="danger" loading={revoke.pending} onClick={() => revoke.run()}>
              Revoke key
            </Button>
          </>
        }
      >
        {revoke.error && <Callout tone="danger">{revoke.error.message}</Callout>}
      </Modal>
    </Card>
  );
}

// ── Webhook ──────────────────────────────────────────────────────────────────────────
function WebhookCard({ webhook, events, deliveries, onSecret }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState(() => ({
    url: webhook?.url || '',
    events: webhook?.events || events,
    isActive: webhook ? webhook.isActive : true,
  }));
  const refresh = () => qc.invalidateQueries({ queryKey: KEY });
  const save = useSubmit(async () => {
    const out = await api('/me/webhook', { method: 'PUT', body: f });
    await refresh();
    if (out.secret)
      onSecret({ title: 'Your signing secret', label: 'Signing secret', value: out.secret });
    else toast.success('Webhook saved.');
  });
  const rotate = useSubmit(async () => {
    const out = await api('/me/webhook/rotate', { method: 'POST' });
    await refresh();
    onSecret({ title: 'Your new signing secret', label: 'Signing secret', value: out.secret });
  });
  const test = useSubmit(async () => {
    const { result } = await api('/me/webhook/test', { method: 'POST' });
    await refresh();
    if (result.ok) toast.success(`Test delivered (HTTP ${result.statusCode}).`);
    else toast.error(`Test failed: ${result.error}`);
  });
  const remove = useSubmit(async () => {
    await api('/me/webhook', { method: 'DELETE' });
    setF({ url: '', events, isActive: true });
    await refresh();
    toast.success('Webhook removed.');
  });
  const toggle = (ev) =>
    setF({
      ...f,
      events: f.events.includes(ev) ? f.events.filter((x) => x !== ev) : [...f.events, ev],
    });
  const failed = [save, rotate, remove].find((s) => s.error && !Object.keys(s.fields).length);

  return (
    <Card padded={false}>
      <div className="flex items-center gap-3 border-b border-line p-4 sm:px-5">
        <Webhook className="h-5 w-5 text-primary" aria-hidden />
        <h2 className="font-heading text-xl font-semibold">Webhook</h2>
      </div>
      <form
        className="space-y-5 p-4 sm:p-5"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          save.run();
        }}
      >
        <p className="text-muted">
          We’ll POST to this address when an order is delivered, fails or is reversed, signed with
          your secret.
        </p>
        {webhook?.disabledAt && (
          <Callout tone="danger" title="Switched off after repeated failures">
            Fix your endpoint, then switch it back on and save.
          </Callout>
        )}
        {failed && <Callout tone="danger">{failed.error.message}</Callout>}
        <Input
          label="Endpoint URL"
          type="url"
          placeholder="https://example.com/hooks/nine"
          value={f.url}
          error={save.fields.url}
          onChange={(e) => setF({ ...f, url: e.target.value })}
        />
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Events</legend>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {events.map((ev) => (
              <label key={ev} className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-[#FFC107]"
                  checked={f.events.includes(ev)}
                  onChange={() => toggle(ev)}
                />
                {EVENT_LABEL[ev]}
              </label>
            ))}
          </div>
          {fieldsFor(save.fields, 'events') && (
            <p className="mt-1.5 text-sm text-danger">{fieldsFor(save.fields, 'events')}</p>
          )}
        </fieldset>
        {webhook && (
          <div className="flex items-center gap-3">
            <Toggle
              checked={f.isActive}
              onChange={(v) => setF({ ...f, isActive: v })}
              label="Send events"
            />
            <span className="text-sm" aria-hidden>
              {f.isActive ? 'Sending events' : 'Paused: no events are sent'}
            </span>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" loading={save.pending}>
            {webhook ? 'Save' : 'Add webhook'}
          </Button>
          {webhook && (
            <>
              <Button
                variant="secondary"
                leftIcon={Send}
                loading={test.pending}
                onClick={() => test.run()}
              >
                Send test
              </Button>
              <Button
                variant="secondary"
                leftIcon={RefreshCw}
                loading={rotate.pending}
                onClick={() => rotate.run()}
              >
                New secret
              </Button>
              <Button
                variant="ghost"
                leftIcon={Trash2}
                loading={remove.pending}
                onClick={() => remove.run()}
              >
                Remove
              </Button>
            </>
          )}
        </div>
      </form>
      {deliveries.length > 0 && (
        <div className="border-t border-line">
          <h3 className="px-4 pt-4 font-heading font-semibold sm:px-5">Recent deliveries</h3>
          <ul className="divide-y divide-line">
            {deliveries.map((d) => (
              <li
                key={d.id}
                className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm sm:px-5"
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{EVENT_LABEL[d.event] || d.event}</span>
                  <span className="block text-muted">
                    {d.reference ? `${d.reference} · ` : ''}
                    {formatLagos(d.createdAt)}
                  </span>
                </span>
                <span className="text-muted">
                  {d.attempts} {d.attempts === 1 ? 'try' : 'tries'}
                  {d.lastStatusCode
                    ? ` · HTTP ${d.lastStatusCode}`
                    : d.lastError
                      ? ` · ${d.lastError}`
                      : ''}
                </span>
                <StatusBadge status={d.status} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

/** Settings › Developers: upgrade to agent/reseller, API keys, webhook. */
export default function Developers() {
  useDocumentMeta('Developers | The Nine Energy');
  const q = useQuery({ queryKey: KEY, queryFn: ({ signal }) => api('/me/developer', { signal }) });
  const [secret, setSecret] = useState(null);
  const d = q.data;
  const isReseller = d && d.tier !== 'customer';
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-3xl font-bold">Developers</h1>
          <p className="mt-2 text-muted">
            {isReseller
              ? `You’re ${d.tier === 'agent' ? 'an agent' : 'a reseller'}. Connect your systems with the reseller API.`
              : 'Resell our services and connect your own systems.'}
          </p>
        </div>
        <Button as={Link} to="/developers" variant="secondary" leftIcon={BookOpen}>
          API docs
        </Button>
      </div>
      {q.isPending && <Skeleton className="h-64" />}
      {q.isError && <Callout tone="danger">We couldn’t load this page. Try again.</Callout>}
      {d && !isReseller && <UpgradeCard request={d.request} />}
      {d && isReseller && (
        <>
          <div className="flex flex-wrap gap-2">
            <Badge tone="success">{TIER_LABEL[d.tier]} pricing</Badge>
            <Badge tone="neutral">{d.requestsPerMinute} requests a minute per key</Badge>
          </div>
          {!d.apiEnabled && (
            <Callout tone="warning" title="The API is paused">
              The reseller API is switched off for now. Your keys will work again when it’s back.
            </Callout>
          )}
          <KeysCard keys={d.keys} apiEnabled={d.apiEnabled} onSecret={setSecret} />
          <WebhookCard
            key={d.webhook?.updatedAt || 'new'}
            webhook={d.webhook}
            events={d.events}
            deliveries={d.deliveries}
            onSecret={setSecret}
          />
        </>
      )}
      <SecretModal secret={secret} onClose={() => setSecret(null)} />
    </div>
  );
}

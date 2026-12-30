import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Pencil, PlugZap } from 'lucide-react';
import {
  Card,
  Button,
  Input,
  Select,
  Callout,
  Skeleton,
  Badge,
  Modal,
  Toggle,
} from '../../../components/ui/index.js';
import { TextArea } from '../../../components/admin/kit.jsx';
import { PasswordInput } from '../../../components/auth/fields.jsx';
import { formatNaira } from '@nine/shared/money';
import { api } from '../../../lib/api.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { formatLagos } from '../../../lib/wallet.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';

const CATEGORIES = {
  payments: 'Payments',
  services: 'Services',
  messaging: 'Messaging',
  identity: 'Identity checks',
  push: 'Push notifications',
  security: 'Security',
  support: 'Support',
};
const SOURCE = { admin: 'Saved here', env: 'From .env', none: 'Not set up' };

function EditModal({ item, onClose }) {
  const qc = useQueryClient();
  const [form, setForm] = useState(() => ({
    enabled: item.enabled,
    mode: item.mode || 'live',
    secrets: Object.fromEntries(item.fields.filter((f) => f.secret).map((f) => [f.key, ''])),
    public: Object.fromEntries(
      item.fields
        .filter((f) => !f.secret)
        .map((f) => [f.key, item.public?.[f.key] ?? f.default ?? '']),
    ),
  }));
  const shown = (f) =>
    !f.showIf || Object.entries(f.showIf).every(([k, v]) => form.public[k] === v);
  // Hidden fields aren't sent. VTpass's mode follows its environment (sandbox = test keys).
  const body = () => {
    const pub = Object.fromEntries(
      item.fields
        .filter((f) => !f.secret && shown(f) && form.public[f.key] !== '')
        .map((f) => [f.key, form.public[f.key]]),
    );
    const mode =
      item.provider === 'vtpass' ? (pub.preset === 'sandbox' ? 'test' : 'live') : form.mode;
    return { ...form, mode, public: pub };
  };
  const save = useSubmit(async () => {
    const out = await api(`/admin/integrations/${item.provider}`, { method: 'PUT', body: body() });
    await qc.invalidateQueries({ queryKey: ['admin', 'integrations'] });
    onClose();
    return out;
  });
  // Nothing saved yet and switched off: typing a key switches it on (the usual intent).
  // Typing a new key means "use it": switch the provider on (the admin can still turn it off).
  // Without this, keys saved with the switch off look set up but customers can't pay.
  const set = (part, k, v) =>
    setForm((f) => ({
      ...f,
      ...(part === 'secrets' && v && !f.secrets[k] ? { enabled: true } : {}),
      [part]: { ...f[part], [k]: v },
    }));
  const fieldErr = (k) =>
    save.fields[`secrets.${k}`] || save.fields[`public.${k}`] || save.fields[k];
  return (
    <Modal
      open
      size="md"
      onClose={() => !save.pending && onClose()}
      title={`${item.label} keys`}
      description="Keys are encrypted at rest and never shown again in full. Leave a secret blank to keep the saved one."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.pending}>
            Cancel
          </Button>
          <Button loading={save.pending} onClick={() => save.run()}>
            Save
          </Button>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.run();
        }}
      >
        {save.error && <Callout tone="danger">{save.error.message}</Callout>}
        <div className="flex items-center justify-between gap-4 rounded-xl border border-line px-4 py-3">
          <span className="text-[15px]">Use {item.label}</span>
          <Toggle
            checked={form.enabled}
            onChange={(v) => setForm((f) => ({ ...f, enabled: v }))}
            label={`Use ${item.label}`}
          />
        </div>
        {!form.enabled && (
          <Callout tone="warning">
            {item.label} is switched off, so it won’t be used even with keys saved. Turn on “Use{' '}
            {item.label}” to use it.
          </Callout>
        )}
        {item.category === 'payments' && (
          <Select
            label="Mode"
            value={form.mode}
            onChange={(e) => setForm((f) => ({ ...f, mode: e.target.value }))}
            options={[
              { value: 'test', label: 'Test keys' },
              { value: 'live', label: 'Live keys' },
            ]}
            hint={
              item.provider === 'paystack'
                ? 'Set from the secret key when you save (sk_test_ or sk_live_).'
                : undefined
            }
          />
        )}
        {item.fields
          .filter(shown)
          .map((f) =>
            f.options ? (
              <Select
                key={f.key}
                label={f.label}
                value={form.public[f.key]}
                onChange={(e) => set('public', f.key, e.target.value)}
                options={f.options}
                hint={f.hint}
                error={fieldErr(f.key)}
              />
            ) : f.secret && f.multiline ? (
              <TextArea
                key={f.key}
                label={f.label}
                rows={5}
                autoComplete="off"
                spellCheck={false}
                placeholder={
                  item.secrets?.[f.key] ? `Saved: ${item.secrets[f.key]}` : f.placeholder
                }
                value={form.secrets[f.key]}
                onChange={(e) => set('secrets', f.key, e.target.value)}
                error={fieldErr(f.key)}
              />
            ) : f.secret ? (
              <PasswordInput
                key={f.key}
                label={f.label}
                autoComplete="off"
                placeholder={item.secrets?.[f.key] || f.placeholder || 'Not set'}
                value={form.secrets[f.key]}
                onChange={(e) => set('secrets', f.key, e.target.value.trim())}
                error={fieldErr(f.key)}
              />
            ) : (
              <Input
                key={f.key}
                label={f.label}
                placeholder={f.placeholder}
                value={form.public[f.key]}
                onChange={(e) => set('public', f.key, e.target.value)}
                error={fieldErr(f.key)}
              />
            ),
          )}
      </form>
    </Modal>
  );
}

function IntegrationCard({ item, onEdit }) {
  const [result, setResult] = useState(null);
  const test = useSubmit(() =>
    api(`/admin/integrations/${item.provider}/test`, { method: 'POST' }),
  );
  const secretFields = (item.fields || []).filter((f) => f.secret);
  return (
    <Card as="section" aria-label={item.label} className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium uppercase tracking-wide text-muted">
            {CATEGORIES[item.category] || item.category}
          </p>
          <h3 className="font-heading text-lg font-semibold">{item.label}</h3>
          <p className="text-[15px] text-muted">{item.description}</p>
        </div>
        <Badge className="shrink-0" tone={item.enabled ? 'success' : 'neutral'}>
          {item.enabled ? (item.mode === 'test' ? 'On · test' : 'On') : 'Off'}
        </Badge>
      </div>
      <dl className="space-y-1.5 text-sm">
        <div className="flex justify-between gap-4">
          <dt className="text-muted">Source</dt>
          <dd>{SOURCE[item.source]}</dd>
        </div>
        {secretFields.map((f) => (
          <div key={f.key} className="flex justify-between gap-4">
            <dt className="text-muted">{f.label}</dt>
            <dd className="truncate font-mono">{item.secrets?.[f.key] || 'Not set'}</dd>
          </div>
        ))}
        {item.updatedAt && (
          <div className="flex justify-between gap-4">
            <dt className="text-muted">Updated</dt>
            <dd className="text-right">
              {formatLagos(item.updatedAt)}
              {item.updatedBy ? ` · ${item.updatedBy}` : ''}
            </dd>
          </div>
        )}
      </dl>
      <div aria-live="polite">
        {test.error && <Callout tone="danger">{test.error.message}</Callout>}
        {result && (
          <Callout tone={result.ok ? 'success' : 'danger'}>
            {result.message ||
              (result.ok && result.balance != null
                ? `Connected. Balance ${formatNaira(result.balance)}, ${result.categories} service categories.`
                : result.ok
                  ? 'Connected.'
                  : 'Test failed.')}
            {result.latencyMs != null ? ` (${result.latencyMs} ms)` : ''}
          </Callout>
        )}
      </div>
      <div className="mt-auto flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" leftIcon={Pencil} onClick={() => onEdit(item)}>
          Edit keys
        </Button>
        <Button
          size="sm"
          variant="ghost"
          leftIcon={PlugZap}
          loading={test.pending}
          onClick={async () => setResult((await test.run()) || null)}
        >
          Test
        </Button>
        {item.settingsAt && (
          <Button as={Link} to={item.settingsAt} variant="ghost" size="sm" leftIcon={ExternalLink}>
            More settings
          </Button>
        )}
      </div>
    </Card>
  );
}

export default function Integrations() {
  useDocumentMeta('Integrations | Admin');
  const [editing, setEditing] = useState(null);
  const q = useQuery({
    queryKey: ['admin', 'integrations'],
    queryFn: () => api('/admin/integrations'),
  });
  if (q.isPending) return <Skeleton className="h-96" />;
  if (q.isError) return <Callout tone="danger">{q.error.message}</Callout>;
  const order = Object.keys(CATEGORIES);
  const items = [...q.data.items].sort(
    (x, y) => order.indexOf(x.category) - order.indexOf(y.category),
  );
  return (
    <div className="space-y-5">
      <Callout tone="info">
        Keys saved here override the server’s .env file. Secrets are encrypted (AES-256-GCM) and
        only the last four characters are ever shown.
      </Callout>
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3 [&>*]:min-w-0">
        {items.map((i) => (
          <IntegrationCard key={i.provider} item={i} onEdit={setEditing} />
        ))}
      </div>
      {editing && <EditModal item={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

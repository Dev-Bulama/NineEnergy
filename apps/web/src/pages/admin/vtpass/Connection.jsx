import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PlugZap, Save } from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import {
  Card,
  Button,
  Input,
  Select,
  Callout,
  Skeleton,
  Badge,
} from '../../../components/ui/index.js';
import { PasswordInput } from '../../../components/auth/fields.jsx';
import { api } from '../../../lib/api.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';
import { AdminError } from './VtpassLayout.jsx';

const PRESETS = [
  { value: 'sandbox', label: 'Sandbox (testing)' },
  { value: 'live', label: 'Live — vtpass.com' },
  { value: 'live_api_service', label: 'Live — api-service.vtpass.com' },
  { value: 'custom', label: 'Custom URL' },
];
const KEYS = [
  ['apiKey', 'API key'],
  ['publicKey', 'Public key'],
  ['secretKey', 'Secret key'],
];

export default function Connection() {
  useDocumentMeta('VTpass connection | Admin');
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['admin', 'vtpass', 'integration'],
    queryFn: () => api('/admin/integrations/vtpass'),
    retry: false,
  });
  const [form, setForm] = useState(null);
  useEffect(() => {
    if (q.data && !form)
      setForm({
        enabled: q.data.enabled,
        preset: q.data.public?.preset || 'sandbox',
        baseUrl: q.data.public?.baseUrl || '',
        secrets: { apiKey: '', publicKey: '', secretKey: '' },
      });
  }, [q.data, form]);

  const body = () => ({
    enabled: form.enabled,
    mode: form.preset === 'sandbox' ? 'test' : 'live',
    secrets: form.secrets,
    public: {
      preset: form.preset,
      ...(form.preset === 'custom' ? { baseUrl: form.baseUrl } : {}),
    },
  });
  const save = useSubmit(async () => {
    const d = await api('/admin/integrations/vtpass', { method: 'PUT', body: body() });
    qc.setQueryData(['admin', 'vtpass', 'integration'], (old) => ({ ...old, ...d }));
    setForm((f) => ({ ...f, secrets: { apiKey: '', publicKey: '', secretKey: '' } }));
    return d;
  });
  const test = useSubmit(() =>
    api('/admin/integrations/vtpass/test', { method: 'POST', body: body() }),
  );
  const [result, setResult] = useState(null);
  const [saved, setSaved] = useState(false);

  if (q.isPending || (!form && !q.isError)) return <Skeleton className="h-96" />;
  if (q.isError) return <AdminError error={q.error} />;
  const d = q.data;
  const setSecret = (k, v) => setForm((f) => ({ ...f, secrets: { ...f.secrets, [k]: v } }));

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.5fr_1fr] [&>*]:min-w-0">
      <Card
        as="form"
        aria-label="VTpass keys"
        onSubmit={async (e) => {
          e.preventDefault();
          setSaved(Boolean(await save.run()));
        }}
        className="space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-heading text-xl font-semibold">API keys</h2>
          <Badge tone={d.enabled ? 'success' : 'neutral'}>
            {d.enabled ? 'Connected' : 'Not connected'}
            {d.source === 'env' ? ' (from .env)' : ''}
          </Badge>
        </div>
        <p className="text-[15px] text-muted">
          From your VTpass dashboard → Settings → API keys. Keys are encrypted at rest and never
          shown again in full. Leave a field blank to keep the saved key.
        </p>
        {save.error && !Object.keys(save.fields).length && (
          <Callout tone="danger">{save.error.message}</Callout>
        )}
        {saved && <Callout tone="success">Saved. Keys are stored encrypted.</Callout>}
        <Select
          label="Environment"
          value={form.preset}
          onChange={(e) => setForm((f) => ({ ...f, preset: e.target.value }))}
          options={PRESETS}
        />
        {form.preset === 'custom' && (
          <Input
            label="Base URL"
            placeholder="https://…/api/"
            value={form.baseUrl}
            onChange={(e) => setForm((f) => ({ ...f, baseUrl: e.target.value }))}
            error={save.fields.baseUrl}
          />
        )}
        {KEYS.map(([k, label]) => (
          <PasswordInput
            key={k}
            label={label}
            autoComplete="off"
            placeholder={d.secrets?.[k] || 'Not set'}
            value={form.secrets[k]}
            onChange={(e) => setSecret(k, e.target.value.trim())}
          />
        ))}
        <label className="flex items-center gap-3 text-[15px]">
          <input
            type="checkbox"
            checked={form.enabled}
            onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))}
            className="h-5 w-5"
          />
          Enable VTpass purchases
        </label>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Button
            type="button"
            variant="secondary"
            leftIcon={PlugZap}
            loading={test.pending}
            onClick={async () => setResult(await test.run())}
          >
            Test connection
          </Button>
          <Button type="submit" leftIcon={Save} loading={save.pending}>
            Save
          </Button>
        </div>
      </Card>

      <Card className="space-y-4 self-start" aria-live="polite">
        <h2 className="font-heading text-xl font-semibold">Connection status</h2>
        <dl className="space-y-2 text-[15px]">
          <div className="flex justify-between gap-4">
            <dt className="text-muted">Endpoint</dt>
            <dd className="break-all text-right font-mono text-sm">{d.baseUrl || '—'}</dd>
          </div>
          {KEYS.map(([k, label]) => (
            <div key={k} className="flex justify-between gap-4">
              <dt className="text-muted">{label}</dt>
              <dd className="font-mono text-sm">{d.secrets?.[k] || 'Not set'}</dd>
            </div>
          ))}
        </dl>
        {test.error && <Callout tone="danger">{test.error.message}</Callout>}
        {result && typeof result === 'object' && (
          <Callout
            tone={result.ok ? 'success' : 'danger'}
            title={result.ok ? 'Connected' : 'Failed'}
          >
            {result.ok
              ? `Balance ${formatNaira(result.balance)} · ${result.categories} categories · ${result.latencyMs} ms`
              : result.message}
          </Callout>
        )}
        <p className="text-sm text-muted">
          Webhook URL for the VTpass dashboard:{' '}
          <code className="break-all">{`${window.location.origin}/api/v1/webhooks/vtpass`}</code>
        </p>
      </Card>
    </div>
  );
}

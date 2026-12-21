import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DownloadCloud, ChevronDown, Plus } from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import {
  Card,
  Button,
  Input,
  Select,
  Callout,
  Skeleton,
  Badge,
  Modal,
  useToast,
} from '../../../components/ui/index.js';
import { api } from '../../../lib/api.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';
import { cn } from '../../../lib/cn.js';
import { AdminError } from './VtpassLayout.jsx';

const SUMMARY_LABELS = {
  newCategories: 'New categories',
  newServices: 'New services',
  changedServices: 'Changed services',
  missingServices: 'No longer on VTpass',
  newVariations: 'New plans',
  priceChanges: 'Price changes',
  removedVariations: 'Removed plans',
};

function Toggle({ checked, onChange, label, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-40',
        checked ? 'bg-primary' : 'bg-surface-3 ring-1 ring-inset ring-line',
      )}
    >
      <span
        aria-hidden
        className={cn(
          'absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all',
          checked ? 'left-[1.375rem] bg-black' : 'left-0.5',
        )}
      />
    </button>
  );
}

export default function Catalogue() {
  useDocumentMeta('Catalogue | Admin');
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({
    queryKey: ['admin', 'catalogue'],
    queryFn: () => api('/admin/catalogue'),
    retry: false,
  });
  const [preview, setPreview] = useState(null);
  const [activateNew, setActivateNew] = useState(true);
  const [open, setOpen] = useState(null);
  const reload = () => {
    qc.invalidateQueries({ queryKey: ['admin', 'catalogue'] });
    qc.invalidateQueries({ queryKey: ['catalogue'] });
  };

  const startImport = useSubmit(async () =>
    setPreview(await api('/admin/vtpass/catalogue/preview', { method: 'POST' })),
  );
  const confirm = useSubmit(async () => {
    const r = await api(`/admin/vtpass/catalogue/${preview.runId}/confirm`, {
      method: 'POST',
      body: { activateNew },
    });
    setPreview(null);
    reload();
    toast.success(
      `Catalogue imported: ${r.counts.services} services, ${r.counts.variations} plans.`,
    );
  });
  const patchService = useSubmit(async (id, body) => {
    await api(`/admin/services/${id}`, { method: 'PATCH', body });
    reload();
  });

  if (q.isPending) return <Skeleton className="h-96" />;
  if (q.isError) return <AdminError error={q.error} />;
  const cats = q.data.categories;
  const total = cats.reduce((n, c) => n + c.services.length, 0);

  return (
    <div className="space-y-8">
      <Card className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-heading text-xl font-semibold">Service catalogue</h2>
          <p className="text-[15px] text-muted">
            {total
              ? `${total} services from VTpass. Syncs daily; import any time to review changes first.`
              : 'Import services, plans and prices from VTpass to start selling.'}
          </p>
        </div>
        <Button
          leftIcon={DownloadCloud}
          loading={startImport.pending}
          onClick={() => startImport.run()}
        >
          Import from VTpass
        </Button>
      </Card>
      {startImport.error && <AdminError error={startImport.error} />}
      {patchService.error && <Callout tone="danger">{patchService.error.message}</Callout>}

      {cats.map((c) => (
        <section key={c.id} aria-labelledby={`cat-${c.id}`} className="space-y-3">
          <h3 id={`cat-${c.id}`} className="font-heading text-lg font-semibold">
            {c.name}
          </h3>
          <Card padded={false} className="divide-y divide-line">
            {c.services.map((s) => (
              <div key={s.id}>
                <div className="flex items-center gap-3 p-4">
                  <button
                    type="button"
                    onClick={() => setOpen(open === s.id ? null : s.id)}
                    aria-expanded={open === s.id}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    {s.image ? (
                      <img src={s.image} alt="" className="h-9 w-9 rounded-lg object-contain" />
                    ) : (
                      <span className="h-9 w-9 shrink-0 rounded-lg bg-surface-3" aria-hidden />
                    )}
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{s.shortName || s.name}</span>
                      <span className="block truncate text-sm text-muted">
                        {s.code} · {s.variations.length} plans
                      </span>
                    </span>
                    <ChevronDown
                      className={cn(
                        'ml-auto h-4 w-4 shrink-0 text-muted transition-transform',
                        open === s.id && 'rotate-180',
                      )}
                      aria-hidden
                    />
                  </button>
                  {s.upstreamMissing && <Badge tone="danger">Removed by VTpass</Badge>}
                  <Toggle
                    checked={s.isActive}
                    label={`${s.shortName || s.name} on sale`}
                    disabled={s.upstreamMissing || patchService.pending}
                    onChange={(v) => patchService.run(s.id, { isActive: v })}
                  />
                </div>
                {open === s.id && <Variations service={s} onChange={reload} />}
              </div>
            ))}
          </Card>
        </section>
      ))}

      <PricingRules catalogue={cats} />

      <Modal
        open={Boolean(preview)}
        onClose={() => setPreview(null)}
        size="lg"
        title="Review VTpass changes"
        description="Nothing changes until you confirm."
        footer={
          <>
            <Button variant="secondary" onClick={() => setPreview(null)}>
              Cancel
            </Button>
            <Button loading={confirm.pending} onClick={() => confirm.run()}>
              Apply import
            </Button>
          </>
        }
      >
        {preview && (
          <div className="space-y-4">
            {confirm.error && <Callout tone="danger">{confirm.error.message}</Callout>}
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {Object.entries(SUMMARY_LABELS).map(([k, label]) => (
                <div key={k} className="rounded-input border border-line p-3">
                  <dt className="text-sm text-muted">{label}</dt>
                  <dd className="font-heading text-2xl font-bold tabular-nums">
                    {preview.diff.summary[k] || 0}
                  </dd>
                </div>
              ))}
            </dl>
            {preview.diff.priceChanges.length > 0 && (
              <div>
                <h3 className="mb-2 font-semibold">Price changes</h3>
                <ul className="max-h-40 space-y-1 overflow-y-auto text-sm">
                  {preview.diff.priceChanges.map((p) => (
                    <li key={`${p.service}-${p.code}`}>
                      {p.name}: {p.from == null ? '—' : formatNaira(p.from)} →{' '}
                      <strong>{formatNaira(p.to)}</strong>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {preview.diff.newServices.some((s) => !s.configurable) && (
              <Callout tone="info">
                Some new services need extra form fields (e.g. insurance) and will stay off until
                configured.
              </Callout>
            )}
            {preview.errors?.length > 0 && (
              <Callout tone="warning">
                {preview.errors.length} items couldn’t be read from VTpass and were skipped.
              </Callout>
            )}
            <label className="flex items-center gap-3 text-[15px]">
              <input
                type="checkbox"
                checked={activateNew}
                onChange={(e) => setActivateNew(e.target.checked)}
                className="h-5 w-5"
              />
              Put new services on sale straight away
            </label>
          </div>
        )}
      </Modal>
    </div>
  );
}

function Variations({ service, onChange }) {
  const [edit, setEdit] = useState({});
  const save = useSubmit(async (v, body) => {
    await api(`/admin/variations/${v.id}`, { method: 'PATCH', body });
    setEdit((e) => ({ ...e, [v.id]: undefined }));
    onChange();
  });
  if (!service.variations.length)
    return <p className="px-4 pb-4 text-sm text-muted">Open amount — no plans.</p>;
  return (
    <div className="relative overflow-x-auto px-4 pb-4">
      {save.error && <Callout tone="danger">{save.error.message}</Callout>}
      <table className="w-full min-w-[36rem] text-sm">
        <caption className="sr-only">{service.name} plans</caption>
        <thead className="text-left text-muted">
          <tr>
            <th className="py-2 font-medium">Plan</th>
            <th className="py-2 text-right font-medium">VTpass cost</th>
            <th className="py-2 text-right font-medium">Selling price</th>
            <th className="py-2 pl-4 font-medium">Override (₦)</th>
            <th className="py-2 font-medium">
              <span className="sr-only">On sale</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {service.variations.map((v) => (
            <tr key={v.id}>
              <td className="py-2 pr-3">
                {v.name}
                {v.upstreamMissing && (
                  <Badge tone="danger" className="ml-2">
                    Removed
                  </Badge>
                )}
              </td>
              <td className="py-2 text-right tabular-nums">
                {v.cost == null ? 'Open' : formatNaira(v.cost)}
              </td>
              <td className="py-2 text-right tabular-nums">
                {v.price == null ? '—' : formatNaira(v.price)}
              </td>
              <td className="py-2 pl-4">
                <form
                  className="flex items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const raw = edit[v.id];
                    const n = raw === '' ? null : Math.round(Number(raw) * 100);
                    if (raw !== undefined && (n === null || n > 0))
                      save.run(v, { priceOverride: n });
                  }}
                >
                  <label className="sr-only" htmlFor={`ov-${v.id}`}>
                    Override price for {v.name}
                  </label>
                  <input
                    id={`ov-${v.id}`}
                    inputMode="decimal"
                    placeholder={v.override ? String(v.override / 100) : 'Auto'}
                    value={edit[v.id] ?? ''}
                    onChange={(e) => setEdit((s) => ({ ...s, [v.id]: e.target.value }))}
                    className="w-24 rounded-lg border border-line bg-surface-2 px-2 py-1"
                  />
                  {edit[v.id] !== undefined && (
                    <Button size="sm" type="submit" loading={save.pending}>
                      Save
                    </Button>
                  )}
                </form>
              </td>
              <td className="py-2 text-right">
                <Toggle
                  checked={v.isActive}
                  label={`${v.name} on sale`}
                  disabled={v.upstreamMissing}
                  onChange={(on) => save.run(v, { isActive: on })}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const KIND_LABEL = { markup: 'Markup', discount: 'Discount', fee: 'Service fee' };
const ruleValue = (r) =>
  r.value_type === 'percent' ? `${(r.value / 100).toFixed(2)}%` : formatNaira(r.value);

function PricingRules({ catalogue }) {
  const qc = useQueryClient();
  const rules = useQuery({
    queryKey: ['admin', 'pricing-rules'],
    queryFn: () => api('/admin/pricing-rules'),
    retry: false,
  });
  const [form, setForm] = useState(null);
  const blank = {
    name: '',
    kind: 'markup',
    scope: 'global',
    scopeId: '',
    tier: '',
    valueType: 'percent',
    value: '',
  };
  const scopeOptions = {
    category: catalogue.map((c) => ({ value: c.id, label: c.name })),
    service: catalogue.flatMap((c) =>
      c.services.map((s) => ({ value: s.id, label: `${c.name} · ${s.shortName || s.name}` })),
    ),
  };
  const create = useSubmit(async () => {
    // Percent → basis points, naira → kobo: both are ×100.
    const value = Math.round(Number(form.value) * 100);
    await api('/admin/pricing-rules', {
      method: 'POST',
      body: {
        name: form.name,
        kind: form.kind,
        scope: form.scope,
        scopeId: form.scope === 'global' ? null : Number(form.scopeId) || null,
        tier: form.tier || null,
        valueType: form.valueType,
        value,
      },
    });
    setForm(null);
    qc.invalidateQueries({ queryKey: ['admin', 'pricing-rules'] });
    qc.invalidateQueries({ queryKey: ['admin', 'catalogue'] });
  });
  const toggle = useSubmit(async (r) => {
    await api(`/admin/pricing-rules/${r.id}`, {
      method: 'PUT',
      body: {
        name: r.name,
        kind: r.kind,
        scope: r.scope,
        scopeId: r.scope_id,
        tier: r.tier,
        valueType: r.value_type,
        value: Number(r.value),
        cap: r.cap ? Number(r.cap) : null,
        isActive: !r.is_active,
      },
    });
    qc.invalidateQueries({ queryKey: ['admin', 'pricing-rules'] });
    qc.invalidateQueries({ queryKey: ['admin', 'catalogue'] });
  });

  return (
    <section aria-labelledby="rules-h" className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h3 id="rules-h" className="font-heading text-lg font-semibold">
          Pricing rules
        </h3>
        <Button size="sm" variant="secondary" leftIcon={Plus} onClick={() => setForm(blank)}>
          Add rule
        </Button>
      </div>
      <p className="text-[15px] text-muted">
        No rules means customers pay the VTpass price and your margin is the VTpass commission. The
        most specific rule wins (plan → service → category → all).
      </p>
      {rules.isError && <AdminError error={rules.error} />}
      {toggle.error && <Callout tone="danger">{toggle.error.message}</Callout>}
      <Card padded={false} className="divide-y divide-line">
        {(rules.data?.items || []).length === 0 && (
          <p className="p-4 text-sm text-muted">No pricing rules yet.</p>
        )}
        {(rules.data?.items || []).map((r) => (
          <div key={r.id} className="flex items-center gap-3 p-4">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{r.name}</p>
              <p className="truncate text-sm text-muted">
                {KIND_LABEL[r.kind]} {ruleValue(r)} · {r.scope}
                {r.tier ? ` · ${r.tier}s` : ''}
              </p>
            </div>
            <Toggle
              checked={Boolean(r.is_active)}
              label={`${r.name} active`}
              onChange={() => toggle.run(r)}
            />
          </div>
        ))}
      </Card>

      <Modal
        open={Boolean(form)}
        onClose={() => setForm(null)}
        title="New pricing rule"
        footer={
          <>
            <Button variant="secondary" onClick={() => setForm(null)}>
              Cancel
            </Button>
            <Button loading={create.pending} onClick={() => create.run()}>
              Save rule
            </Button>
          </>
        }
      >
        {form && (
          <div className="space-y-4">
            {create.error && !Object.keys(create.fields).length && (
              <Callout tone="danger">{create.error.message}</Callout>
            )}
            <Input
              label="Name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              error={create.fields.name}
            />
            <div className="grid grid-cols-2 gap-3">
              <Select
                label="Type"
                value={form.kind}
                onChange={(e) => setForm({ ...form, kind: e.target.value })}
                options={Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label }))}
              />
              <Select
                label="Applies to"
                value={form.scope}
                onChange={(e) => setForm({ ...form, scope: e.target.value, scopeId: '' })}
                options={[
                  { value: 'global', label: 'Everything' },
                  { value: 'category', label: 'A category' },
                  { value: 'service', label: 'A service' },
                ]}
              />
            </div>
            {form.scope !== 'global' && (
              <Select
                label={form.scope === 'category' ? 'Category' : 'Service'}
                placeholder="Choose…"
                value={form.scopeId}
                onChange={(e) => setForm({ ...form, scopeId: e.target.value })}
                options={scopeOptions[form.scope]}
                error={create.fields.scopeId}
              />
            )}
            <div className="grid grid-cols-2 gap-3">
              <Select
                label="Value type"
                value={form.valueType}
                onChange={(e) => setForm({ ...form, valueType: e.target.value })}
                options={[
                  { value: 'percent', label: 'Percent (%)' },
                  { value: 'flat', label: 'Flat (₦)' },
                ]}
              />
              <Input
                label={form.valueType === 'percent' ? 'Percent' : 'Amount (₦)'}
                inputMode="decimal"
                value={form.value}
                onChange={(e) => setForm({ ...form, value: e.target.value })}
                error={create.fields.value}
              />
            </div>
            <Select
              label="Customer tier"
              value={form.tier}
              onChange={(e) => setForm({ ...form, tier: e.target.value })}
              options={[
                { value: '', label: 'All customers' },
                { value: 'customer', label: 'Customers' },
                { value: 'agent', label: 'Agents' },
                { value: 'reseller', label: 'Resellers' },
              ]}
            />
          </div>
        )}
      </Modal>
    </section>
  );
}

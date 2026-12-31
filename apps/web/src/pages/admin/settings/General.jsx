import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, Save } from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import {
  Card,
  Button,
  Input,
  Select,
  Callout,
  Skeleton,
  Badge,
  Toggle,
} from '../../../components/ui/index.js';
import { Tabs, TextArea } from '../../../components/admin/kit.jsx';
import { api } from '../../../lib/api.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { formatLagos } from '../../../lib/wallet.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';

const GROUPS = [
  { value: 'site', label: 'Site' },
  { value: 'limits', label: 'Limits' },
  { value: 'funding', label: 'Funding fees' },
  { value: 'security', label: 'Security' },
  { value: 'platform', label: 'Platform' },
];

/** Leaf fields stored in kobo: edited in naira. Nullable ones accept blank = no cap. */
const KOBO = new Set([
  'dailyLimit',
  'maxBalance',
  'maxPerTransaction',
  'minFunding',
  'maxFunding',
  'lowBalance',
  'flat',
  'flatFrom',
  'cap',
  'pointValue',
  'fee',
  'min',
  'maxPerDay',
]);
const LONG = new Set(['maintenance.message', 'address', 'requirement']);
const LABELS = {
  1: 'Tier 1',
  2: 'Tier 2',
  3: 'Tier 3',
  bps: 'Fee (basis points)',
  flat: 'Flat fee (₦)',
  flatFrom: 'Flat fee applies from (₦)',
  cap: 'Fee cap (₦)',
  dailyLimit: 'Daily purchase limit (₦)',
  maxBalance: 'Maximum balance (₦)',
  maxPerTransaction: 'Largest single purchase (₦)',
  minFunding: 'Smallest top-up (₦)',
  maxFunding: 'Largest top-up (₦)',
  lowBalance: 'Alert when balance falls below (₦)',
  checkout: 'Card checkout',
  virtual_account: 'Bank transfer',
  maxAttempts: 'Attempts before lock',
  minutes: 'Lock for (minutes)',
  rememberDays: '“Remember me” sessions (days)',
  shortHours: 'Other sessions (hours)',
  staffIdleMinutes: 'Staff idle sign-out (minutes)',
  reminderHoursBefore: 'Reminder (hours before)',
  maxActivePerUser: 'Active schedules per customer',
  preferredBank: 'Preferred bank (Paystack slug)',
  high: 'High priority (hours)',
  normal: 'Normal priority (hours)',
  low: 'Low priority (hours)',
  ios: 'iOS',
  android: 'Android',
  x: 'X (Twitter)',
  whatsapp: 'WhatsApp',
  linkedin: 'LinkedIn',
  tiktok: 'TikTok',
  scheduledPurchases: 'Scheduled purchases',
  promoCodes: 'Promo codes',
  gasOil: 'Gas & oil orders (coming soon)',
  withdrawals: 'Withdrawals of earnings',
  marketers: 'Marketers',
  giftShop: 'Gift shop (1 point per successful purchase)',
  minPurchases: 'Successful purchases needed to become a marketer',
  termsUrl: 'Terms & conditions link',
  pickupAddress: 'Gift collection address (blank = contact address)',
  pickupHours: 'Gift collection hours, e.g. Mon–Fri 9am–5pm',
  permitNumber: 'Approval / permit number',
  fee: 'Fee per withdrawal (₦)',
  min: 'Smallest withdrawal (₦)',
  maxPerDay: 'Most a customer can withdraw a day (₦)',
  enabled: 'Switched on',
  requestsPerMinute: 'Requests per minute, per key',
  liveUrl: 'Live server (blank = this website)',
  testUrl: 'Test server',
  useTest: 'Send the apps to the test server',
};
const HINTS = {
  bps: '100 = 1%. Capped at 10%.',
  maxBalance: 'Blank = no cap. Applies to card and bank funding.',
  cap: 'Blank = no cap.',
  staffIdleMinutes: '20–720. Staff are signed out after this long without activity.',
  rememberDays: 'Up to 30.',
  liveUrl: 'For example https://thenineenergy.com',
  testUrl: 'For example https://test.thenineenergy.com',
};
const OPTIONS = {
  'wallet.feeBearer': [
    { value: 'customer', label: 'Customer pays (fee added at checkout)' },
    { value: 'platform', label: 'Platform absorbs the fee' },
  ],
};

const ORDER = [
  'phone',
  'whatsapp',
  'email',
  'address',
  'hours',
  'facebook',
  'instagram',
  'x',
  'linkedin',
  'tiktok',
  'label',
  'requirement',
  'dailyLimit',
  'maxBalance',
  'bps',
  'flat',
  'flatFrom',
  'cap',
  'minFunding',
  'maxFunding',
  'maxAttempts',
  'minutes',
  'rememberDays',
  'shortHours',
  'staffIdleMinutes',
  'high',
  'normal',
  'low',
  'ios',
  'android',
  'reminderHoursBefore',
  'maxActivePerUser',
  'enabled',
  'preferredBank',
  'liveUrl',
  'testUrl',
  'useTest',
];
const rank = (k) => (ORDER.includes(k) ? ORDER.indexOf(k) : ORDER.length);
const ordered = (o) => Object.keys(o).sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1));

const human = (k) =>
  LABELS[k] ||
  String(k)
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/^./, (c) => c.toUpperCase());

/** Kobo leaves become naira strings for editing, and back on save. */
function toForm(v, k) {
  if (v && typeof v === 'object' && !Array.isArray(v))
    return Object.fromEntries(Object.entries(v).map(([kk, vv]) => [kk, toForm(vv, kk)]));
  if (KOBO.has(k)) return v == null ? '' : String(v / 100);
  if (typeof v === 'number') return String(v);
  return v;
}
function fromForm(v, orig, k) {
  if (orig && typeof orig === 'object' && !Array.isArray(orig))
    return Object.fromEntries(
      Object.entries(v).map(([kk, vv]) => [kk, fromForm(vv, orig[kk], kk)]),
    );
  if (KOBO.has(k)) return v === '' ? null : Math.round(Number(v) * 100);
  if (typeof orig === 'number') return v === '' ? null : Number(v);
  return v;
}

function Field({ path, name, value, orig, onChange, errors, settingKey }) {
  const err = errors[path.join('.')] || (path.length === 0 ? errors.value : undefined);
  const label = path.length ? human(name) : 'Value';
  if (orig && typeof orig === 'object' && !Array.isArray(orig)) {
    const nested = Object.values(orig).some((x) => x && typeof x === 'object');
    const body = (
      <div className={nested ? 'space-y-4' : 'grid grid-cols-1 gap-4 sm:grid-cols-2'}>
        {ordered(orig).map((k) => (
          <Field
            key={k}
            path={[...path, k]}
            name={k}
            value={value[k]}
            orig={orig[k]}
            settingKey={settingKey}
            errors={errors}
            onChange={(v) => onChange({ ...value, [k]: v })}
          />
        ))}
      </div>
    );
    if (!path.length) return body;
    return (
      <fieldset className="space-y-3 rounded-xl border border-line p-4">
        <legend className="px-1 font-medium">{label}</legend>
        {body}
      </fieldset>
    );
  }
  if (typeof orig === 'boolean')
    return (
      <div className="flex items-center justify-between gap-4 rounded-xl border border-line px-4 py-3">
        <span className="text-[15px]">{path.length ? label : 'On'}</span>
        <Toggle
          checked={Boolean(value)}
          onChange={onChange}
          label={path.length ? label : 'On'}
          // Gas & oil delivery is in coming-soon mode until ordering is built.
          disabled={settingKey === 'features' && path.at(-1) === 'gasOil' && !value}
        />
      </div>
    );
  if (OPTIONS[settingKey] && !path.length)
    return (
      <Select
        label="Value"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        options={OPTIONS[settingKey]}
        error={err}
      />
    );
  if (LONG.has(path.length ? name : settingKey))
    return (
      <TextArea
        label={label}
        value={value ?? ''}
        rows={3}
        onChange={(e) => onChange(e.target.value)}
        error={err}
      />
    );
  const numeric = typeof orig === 'number' || KOBO.has(name);
  return (
    <Input
      label={label}
      value={value ?? ''}
      inputMode={numeric ? 'decimal' : undefined}
      hint={HINTS[name]}
      onChange={(e) => onChange(numeric ? e.target.value.replace(/[^\d.]/g, '') : e.target.value)}
      error={err}
    />
  );
}

function summary(v, k) {
  if (v == null) return k && KOBO.has(k) ? 'No cap' : '—';
  if (typeof v === 'boolean') return v ? 'On' : 'Off';
  if (KOBO.has(k)) return formatNaira(v);
  if (typeof v === 'object') return null;
  return String(v);
}

function SettingCard({ item }) {
  const qc = useQueryClient();
  const [form, setForm] = useState(() => toForm(item.value));
  const [reason, setReason] = useState('');
  const [saved, setSaved] = useState(false);
  const serverValue = JSON.stringify(item.value);
  // Follow the server when it changes (after a save here, or someone else's).
  useEffect(() => setForm(toForm(JSON.parse(serverValue))), [serverValue]);
  const dirty = JSON.stringify(fromForm(form, item.value)) !== serverValue;
  const save = useSubmit(async () => {
    const out = await api(`/admin/settings/${item.key}`, {
      method: 'PUT',
      body: { value: fromForm(form, item.value), ...(reason.trim() ? { reason } : {}) },
    });
    await qc.invalidateQueries({ queryKey: ['admin', 'settings'] });
    setReason('');
    setSaved(true);
    return out;
  });
  const id = `setting-${item.key.replace(/\./g, '-')}`;
  return (
    <Card as="section" aria-labelledby={id} className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id={id} className="font-heading text-lg font-semibold">
            {item.label}
          </h3>
          <p className="font-mono text-xs text-muted">{item.key}</p>
          {item.hint && <p className="mt-1 max-w-2xl text-sm text-muted">{item.hint}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {item.money && <Badge tone="warning">Money rule</Badge>}
          {item.locked && (
            <Badge tone="neutral">
              <Lock className="mr-1 inline h-3 w-3" aria-hidden />
              Fixed
            </Badge>
          )}
        </div>
      </div>
      {item.locked ? (
        <p className="text-[15px]">
          {summary(item.value)}{' '}
          <span className="text-muted">— reports, receipts and the ledger depend on this.</span>
        </p>
      ) : (
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setSaved(false);
            await save.run();
          }}
          onChange={() => setSaved(false)}
        >
          {save.error && <Callout tone="danger">{save.error.message}</Callout>}
          {saved && !dirty && <Callout tone="success">Saved.</Callout>}
          <Field
            path={[]}
            name={item.key}
            value={form}
            orig={item.value}
            settingKey={item.key}
            errors={save.fields}
            onChange={(v) => {
              setSaved(false);
              setForm(v);
            }}
          />
          {item.money && dirty && (
            <TextArea
              label="Reason for the change"
              hint="Required for money rules. Recorded in the audit log."
              required
              value={reason}
              maxLength={255}
              onChange={(e) => setReason(e.target.value)}
              error={save.fields.reason}
            />
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted">
              {item.changedAt ? `Last changed ${formatLagos(item.changedAt)}` : 'Default value'}
            </p>
            <div className="flex gap-2">
              {dirty && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setForm(toForm(item.value));
                    save.setFields({});
                    save.setError(null);
                  }}
                >
                  Undo
                </Button>
              )}
              <Button
                type="submit"
                leftIcon={Save}
                loading={save.pending}
                disabled={!dirty || (item.money && reason.trim().length < 5)}
              >
                Save
              </Button>
            </div>
          </div>
        </form>
      )}
    </Card>
  );
}

export default function GeneralSettings() {
  useDocumentMeta('Settings | Admin');
  const [params, setParams] = useSearchParams();
  const group = GROUPS.some((g) => g.value === params.get('group')) ? params.get('group') : 'site';
  const q = useQuery({
    queryKey: ['admin', 'settings'],
    queryFn: () => api('/admin/settings'),
  });
  if (q.isPending) return <Skeleton className="h-96" />;
  if (q.isError) return <Callout tone="danger">{q.error.message}</Callout>;
  const items = q.data.items.filter((i) => i.group === group);
  return (
    <div className="space-y-5">
      <Tabs
        label="Setting groups"
        value={group}
        onChange={(v) => setParams(v === 'site' ? {} : { group: v }, { replace: true })}
        tabs={GROUPS}
      />
      {(group === 'limits' || group === 'funding') && (
        <Callout tone="info">
          Changes to money rules take effect immediately for every customer and need a written
          reason.
        </Callout>
      )}
      <div
        role="tabpanel"
        aria-label={GROUPS.find((g) => g.value === group).label}
        className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2 [&>*]:min-w-0"
      >
        {items.map((item) => (
          <SettingCard key={item.key} item={item} />
        ))}
      </div>
    </div>
  );
}

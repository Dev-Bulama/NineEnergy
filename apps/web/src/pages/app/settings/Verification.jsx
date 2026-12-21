import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, Fingerprint, FileText, CircleCheck, Clock3, Lock } from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import {
  Card,
  Button,
  Input,
  Select,
  Callout,
  Badge,
  Skeleton,
  useToast,
} from '../../../components/ui/index.js';
import { Section } from '../Security.jsx';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../lib/auth.jsx';
import { useSubmit } from '../../../lib/useSubmit.js';
import { readAsBase64, formatBytes } from '../../../lib/files.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';
import { cn } from '../../../lib/cn.js';

const money = (k) => (k == null ? 'No limit' : formatNaira(k));

/** KYC tiers: what each allows, and the steps to move up. */
export default function Verification() {
  useDocumentMeta('Verification & limits | The Nine Energy');
  const q = useQuery({ queryKey: ['kyc'], queryFn: ({ signal }) => api('/kyc', { signal }) });
  const d = q.data;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-heading text-3xl font-bold">Verification &amp; limits</h1>
        <p className="mt-2 text-muted">
          Verify your identity to raise how much you can spend each day and keep in your wallet.
        </p>
      </div>
      {q.isPending && <Skeleton className="h-64" />}
      {q.isError && <Callout tone="danger">We couldn’t load your verification status.</Callout>}
      {d && (
        <>
          <ul className="grid gap-4 md:grid-cols-3" aria-label="Account tiers">
            {d.tiers.map((t) => {
              const current = t.tier === d.tier;
              const done = t.tier <= d.tier;
              return (
                <li key={t.tier}>
                  <Card
                    padded={false}
                    className={cn('h-full p-5', current && 'border-primary bg-primary/[0.06]')}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="font-heading text-lg font-semibold">{t.label}</h2>
                      {current ? (
                        <Badge tone="primary">Your tier</Badge>
                      ) : done ? (
                        <CircleCheck className="h-5 w-5 text-success" aria-label="Completed" />
                      ) : (
                        <Lock className="h-4 w-4 text-muted" aria-label="Locked" />
                      )}
                    </div>
                    <p className="mt-1 text-sm text-muted">{t.requirement}</p>
                    <dl className="mt-4 space-y-2 text-[15px]">
                      <div className="flex justify-between gap-2">
                        <dt className="text-white/75">Daily spend</dt>
                        <dd className="font-semibold tabular-nums">{money(t.dailyLimit)}</dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-white/75">Max balance</dt>
                        <dd className="font-semibold tabular-nums">{money(t.maxBalance)}</dd>
                      </div>
                    </dl>
                  </Card>
                </li>
              );
            })}
          </ul>
          {d.tier < 2 ? <Tier2 sub={d.tier2} /> : <Done tier={2} sub={d.tier2} />}
          {d.tier >= 2 && (d.tier >= 3 ? <Done tier={3} sub={d.tier3} /> : <Tier3 sub={d.tier3} />)}
        </>
      )}
    </div>
  );
}

function Done({ tier, sub }) {
  return (
    <Section
      id={`tier${tier}`}
      icon={BadgeCheck}
      title={tier === 2 ? 'Identity verified' : 'Address and ID verified'}
      description={
        tier === 2 && sub
          ? `${sub.idType.toUpperCase()} ending ${sub.last4} matched your name.`
          : 'You have the highest limits.'
      }
    />
  );
}

function Tier2({ sub }) {
  const qc = useQueryClient();
  const { user, setUser } = useAuth();
  const toast = useToast();
  const [form, setForm] = useState({ idType: 'bvn', idNumber: '', dateOfBirth: '' });
  const submit = useSubmit(async (e) => {
    e.preventDefault();
    await api('/kyc/tier2', { method: 'POST', body: form });
    setUser({ ...user, kycTier: 2 });
    qc.invalidateQueries({ queryKey: ['kyc'] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
    toast.success('Identity verified. Your limits are higher now.');
  });
  return (
    <Section
      id="tier2"
      icon={Fingerprint}
      title="Upgrade to Tier 2"
      description={`Verify your BVN or NIN. The name on it must match your account name (${user.firstName} ${user.lastName}). We never store the number in readable form.`}
    >
      <form onSubmit={submit.run} className="space-y-4" noValidate>
        {submit.error && !Object.keys(submit.fields).length && (
          <Callout tone="danger">{submit.error.message}</Callout>
        )}
        {sub?.status === 'failed' && !submit.error && (
          <Callout tone="warning">Last attempt: {sub.message}</Callout>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Select
            label="ID type"
            value={form.idType}
            onChange={(e) => setForm({ ...form, idType: e.target.value })}
            options={[
              { value: 'bvn', label: 'BVN (Bank Verification Number)' },
              { value: 'nin', label: 'NIN (National Identity Number)' },
            ]}
          />
          <Input
            label={form.idType === 'bvn' ? 'BVN' : 'NIN'}
            inputMode="numeric"
            autoComplete="off"
            maxLength={11}
            value={form.idNumber}
            onChange={(e) => {
              setForm({ ...form, idNumber: e.target.value.replace(/\D/g, '') });
              submit.clearField('idNumber');
            }}
            error={submit.fields.idNumber}
            hint="11 digits"
          />
        </div>
        <Input
          label="Date of birth"
          type="date"
          value={form.dateOfBirth}
          onChange={(e) => {
            setForm({ ...form, dateOfBirth: e.target.value });
            submit.clearField('dateOfBirth');
          }}
          error={submit.fields.dateOfBirth}
          className="sm:max-w-xs"
        />
        <Button type="submit" loading={submit.pending}>
          Verify
        </Button>
      </form>
    </Section>
  );
}

function Tier3({ sub }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState({ address: '', city: '', state: '', idType: 'passport' });
  const [file, setFile] = useState(null);
  const submit = useSubmit(async (e) => {
    e.preventDefault();
    await api('/kyc/tier3', {
      method: 'POST',
      body: {
        ...form,
        document: file
          ? { fileName: file.name, contentBase64: await readAsBase64(file) }
          : undefined,
      },
    });
    qc.invalidateQueries({ queryKey: ['kyc'] });
    toast.success('Documents sent for review.');
  });
  if (sub?.status === 'pending')
    return (
      <Section
        id="tier3"
        icon={Clock3}
        title="Tier 3 under review"
        description="We’re checking your address and ID. This usually takes 1–2 working days, and we’ll notify you."
      />
    );
  const field = (key) => ({
    value: form[key],
    onChange: (e) => {
      setForm({ ...form, [key]: e.target.value });
      submit.clearField(key);
    },
    error: submit.fields[key],
  });
  return (
    <Section
      id="tier3"
      icon={FileText}
      title="Upgrade to Tier 3"
      description="Add your home address and a clear photo or scan of a valid ID. Our team reviews it."
    >
      <form onSubmit={submit.run} className="space-y-4" noValidate>
        {sub?.status === 'rejected' && (
          <Callout tone="warning">Your last submission wasn’t approved: {sub.message}</Callout>
        )}
        {submit.error && !Object.keys(submit.fields).length && (
          <Callout tone="danger">{submit.error.message}</Callout>
        )}
        <Input label="Street address" autoComplete="street-address" {...field('address')} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="City" autoComplete="address-level2" {...field('city')} />
          <Input label="State" autoComplete="address-level1" {...field('state')} />
        </div>
        <Select
          label="ID document"
          {...field('idType')}
          options={[
            { value: 'passport', label: 'International passport' },
            { value: 'drivers_licence', label: 'Driver’s licence' },
            { value: 'voters_card', label: 'Voter’s card' },
            { value: 'nin_slip', label: 'NIN slip' },
          ]}
        />
        <div>
          <label htmlFor="kyc-doc" className="mb-2 block font-heading text-[15px] font-semibold">
            Upload ID
          </label>
          <input
            id="kyc-doc"
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            onChange={(e) => {
              setFile(e.target.files?.[0] || null);
              submit.clearField('document');
            }}
            aria-describedby="kyc-doc-hint"
            className="block w-full text-sm text-muted file:mr-4 file:rounded-full file:border-0 file:bg-surface-3 file:px-4 file:py-2 file:font-semibold file:text-white"
          />
          <p id="kyc-doc-hint" className="mt-1.5 text-sm text-muted">
            {file
              ? `${file.name} · ${formatBytes(file.size)}`
              : 'JPG, PNG, WebP or PDF, up to 5 MB.'}
          </p>
          {submit.fields.document && (
            <p className="mt-1.5 text-sm text-danger" role="alert">
              {submit.fields.document}
            </p>
          )}
        </div>
        <Button type="submit" loading={submit.pending}>
          Submit for review
        </Button>
      </form>
    </Section>
  );
}

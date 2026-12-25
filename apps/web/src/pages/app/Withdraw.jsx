import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Landmark, CheckCircle2 } from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import {
  Button,
  Callout,
  Card,
  EmptyState,
  Input,
  Select,
  Skeleton,
  StatusBadge,
  useToast,
} from '../../components/ui/index.js';
import { api } from '../../lib/api.js';
import { useSubmit } from '../../lib/useSubmit.js';
import { formatLagos } from '../../lib/wallet.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';

const STATUS_TEXT = {
  pending: 'Waiting for approval',
  processing: 'On its way to your bank',
  paid: 'Paid',
  rejected: 'Not approved: money returned',
  failed: 'Transfer failed: money returned',
};

/** Withdraw earnings (referral rewards and cashback) to a bank account. */
export default function Withdraw() {
  useDocumentMeta('Withdraw earnings | The Nine Energy');
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({
    queryKey: ['withdrawals'],
    queryFn: ({ signal }) => api('/withdrawals', { signal }),
  });
  const banks = useQuery({
    queryKey: ['withdrawals', 'banks'],
    queryFn: ({ signal }) => api('/withdrawals/banks', { signal }),
    enabled: Boolean(q.data?.enabled && q.data.available > 0),
    staleTime: 3600_000,
  });
  const [form, setForm] = useState({ bankCode: '', accountNumber: '', amount: '', pin: '' });
  const [account, setAccount] = useState(null);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  // Look the account name up as soon as the bank and 10 digits are in.
  const lookup = useSubmit((body) => api('/withdrawals/resolve', { method: 'POST', body }));
  useEffect(() => {
    setAccount(null);
    if (!form.bankCode || form.accountNumber.length !== 10) return;
    let live = true;
    lookup
      .run({ bankCode: form.bankCode, accountNumber: form.accountNumber })
      .then((r) => live && r && setAccount(r))
      .catch(() => {});
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.bankCode, form.accountNumber]);

  const submit = useSubmit(async () => {
    const out = await api('/withdrawals', {
      method: 'POST',
      body: { ...form, amount: Math.round(Number(form.amount) * 100) },
    });
    setForm({ bankCode: form.bankCode, accountNumber: form.accountNumber, amount: '', pin: '' });
    qc.invalidateQueries({ queryKey: ['withdrawals'] });
    qc.invalidateQueries({ queryKey: ['wallet'] });
    toast.success(`Request sent: ${formatNaira(out.amount)} to ${out.bankName}`);
  });

  if (q.isPending) return <Skeleton className="mx-auto h-80 max-w-3xl" />;
  if (q.isError) return <Callout tone="danger">{q.error.message}</Callout>;
  const d = q.data;
  if (!d.enabled)
    return (
      <div className="mx-auto max-w-3xl">
        <EmptyState
          as="h1"
          icon={Landmark}
          title="Withdrawals aren’t available right now"
          description="Please check back later."
        />
      </div>
    );
  const kobo = Math.round(Number(form.amount || 0) * 100);
  const most = Math.max(0, d.available - d.fee);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="font-heading text-3xl font-bold">Withdraw earnings</h1>
        <p className="mt-2 text-muted">
          Send what you’ve earned from referrals and cashback to your bank account. Money you added
          to your wallet stays there for purchases.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <p className="text-sm text-muted">You can withdraw</p>
          <p
            className="mt-1 font-heading text-4xl font-bold tabular-nums"
            data-testid="withdrawable"
          >
            {formatNaira(most)}
          </p>
          <p className="mt-1 text-sm text-muted">
            {formatNaira(d.earned)} earned · {formatNaira(d.fee)} fee per withdrawal
          </p>
        </Card>
        <Card>
          <p className="text-sm font-medium">How it works</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted">
            <li>The smallest withdrawal is {formatNaira(d.min)}.</li>
            <li>Our team checks each request, usually within one working day.</li>
            <li>If it can’t be paid, the full amount goes back to your wallet.</li>
          </ul>
        </Card>
      </div>

      {most < d.min ? (
        <Callout tone="info">
          You need at least {formatNaira(d.min + d.fee)} in earnings to withdraw.{' '}
          <Link to="/app/referrals" className="font-medium underline">
            Invite friends
          </Link>{' '}
          to earn more.
        </Callout>
      ) : (
        <Card>
          <form
            className="grid gap-4 sm:grid-cols-2"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              submit.run();
            }}
          >
            {submit.error && !Object.keys(submit.fields).length && (
              <Callout tone="danger" className="sm:col-span-2">
                {submit.error.message}
              </Callout>
            )}
            <Select
              label="Bank"
              placeholder={banks.isPending ? 'Loading banks…' : 'Choose your bank'}
              options={(banks.data?.items || []).map((b) => ({ value: b.code, label: b.name }))}
              value={form.bankCode}
              onChange={(e) => set('bankCode', e.target.value)}
              error={submit.fields.bankCode}
            />
            <Input
              label="Account number"
              inputMode="numeric"
              autoComplete="off"
              value={form.accountNumber}
              onChange={(e) => set('accountNumber', e.target.value.replace(/\D/g, '').slice(0, 10))}
              error={
                submit.fields.accountNumber ||
                lookup.fields.accountNumber ||
                (lookup.error && !lookup.fields.accountNumber ? lookup.error.message : undefined)
              }
              hint={lookup.pending ? 'Checking…' : undefined}
            />
            {account && (
              <p
                className="flex items-center gap-2 text-sm font-medium text-success sm:col-span-2"
                data-testid="account-name"
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden /> {account.accountName}
              </p>
            )}
            <Input
              label="Amount (₦)"
              inputMode="decimal"
              value={form.amount}
              onChange={(e) => set('amount', e.target.value.replace(/[^\d.]/g, '').slice(0, 12))}
              error={submit.fields.amount}
              hint={
                kobo
                  ? `${formatNaira(kobo + d.fee)} leaves your wallet, including the fee`
                  : `Up to ${formatNaira(most)}`
              }
            />
            <Input
              label="Transaction PIN"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={4}
              value={form.pin}
              onChange={(e) => set('pin', e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="••••"
              error={submit.fields.pin}
            />
            <div className="sm:col-span-2">
              <Button
                type="submit"
                loading={submit.pending}
                disabled={!account || !kobo || form.pin.length !== 4}
              >
                Withdraw {kobo ? formatNaira(kobo) : ''}
              </Button>
            </div>
          </form>
        </Card>
      )}

      <section aria-labelledby="withdrawals-heading" className="space-y-3">
        <h2 id="withdrawals-heading" className="font-heading text-xl font-semibold">
          Your withdrawals
        </h2>
        {d.items.length === 0 ? (
          <p className="text-muted">None yet.</p>
        ) : (
          <Card padded={false}>
            <ul className="divide-y divide-line">
              {d.items.map((w) => (
                <li key={w.id} className="flex flex-wrap items-center gap-3 p-4 sm:px-5">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">
                      {w.bankName} {w.accountNumber}
                    </span>
                    <span className="block text-sm text-muted">
                      {STATUS_TEXT[w.status]} · {formatLagos(w.createdAt)}
                      {w.note && w.status === 'rejected' ? ` · ${w.note}` : ''}
                    </span>
                  </span>
                  <StatusBadge status={w.status} />
                  <span className="font-semibold tabular-nums">{formatNaira(w.amount)}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>
    </div>
  );
}

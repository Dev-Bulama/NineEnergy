import { useEffect, useMemo, useRef, useState } from 'react';
import { CreditCard, Landmark, Lock } from 'lucide-react';
import { formatNaira, toKobo } from '@nine/shared/money';
import { fundingQuote } from '@nine/shared/fees';
import { Modal, Button, Input, Callout, AmountChipGroup } from '../ui/index.js';
import { api } from '../../lib/api.js';
import { useSubmit } from '../../lib/useSubmit.js';
import { cn } from '../../lib/cn.js';
import VirtualAccountCard from './VirtualAccountCard.jsx';

const CHIPS = [100_000, 200_000, 500_000, 1_000_000, 2_000_000, 5_000_000, 10_000_000];

function newKey() {
  return (crypto.randomUUID?.() || `${Date.now()}${Math.random()}`).replace(/[^A-Za-z0-9]/g, '');
}

/**
 * Fund wallet: card/bank/USSD through Paystack checkout (with the fee shown up front), or
 * bank transfer to the user's dedicated account.
 */
export default function FundWalletModal({ open, onClose, wallet }) {
  const [method, setMethod] = useState('card');
  const [amount, setAmount] = useState(500_000);
  const [other, setOther] = useState(false);
  const [otherText, setOtherText] = useState('');
  const keyRef = useRef(newKey());
  const { limits, fees, bearer } = wallet.funding;

  useEffect(() => {
    if (open) keyRef.current = newKey();
  }, [open]);

  const typed = useMemo(() => {
    if (!other) return { kobo: amount };
    if (!otherText) return { kobo: null };
    try {
      return { kobo: toKobo(otherText) };
    } catch {
      return { kobo: null, error: 'Enter a valid amount, e.g. 2500 or 2500.50' };
    }
  }, [other, otherText, amount]);

  const rangeError =
    typed.kobo != null && (typed.kobo < limits.minFunding || typed.kobo > limits.maxFunding)
      ? `Enter between ${formatNaira(limits.minFunding)} and ${formatNaira(limits.maxFunding)}`
      : null;
  const q = typed.kobo && !rangeError ? fundingQuote(typed.kobo, fees.checkout, bearer) : null;

  const submit = useSubmit(async () => {
    const res = await api('/wallet/fund', {
      method: 'POST',
      body: { amount: typed.kobo },
      headers: { 'Idempotency-Key': keyRef.current },
    });
    window.location.assign(res.funding.authorizationUrl);
  });

  const tabs = [
    { id: 'card', label: 'Pay online', icon: CreditCard },
    wallet.virtualAccountsEnabled && { id: 'transfer', label: 'Bank transfer', icon: Landmark },
  ].filter(Boolean);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Fund wallet"
      description="Add money to pay for electricity, airtime, data and more."
    >
      {tabs.length > 1 && (
        <div
          role="tablist"
          aria-label="Funding method"
          className="mb-5 grid grid-cols-2 gap-2 rounded-full bg-surface-2 p-1"
        >
          {tabs.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`fund-tab-${id}`}
              aria-selected={method === id}
              aria-controls={`fund-panel-${id}`}
              onClick={() => setMethod(id)}
              className={cn(
                'flex items-center justify-center gap-2 rounded-full px-3 py-2 text-sm font-medium',
                method === id ? 'bg-primary text-black' : 'text-white hover:bg-white/5',
              )}
            >
              <Icon className="h-4 w-4" aria-hidden />
              {label}
            </button>
          ))}
        </div>
      )}

      {method === 'card' ? (
        <div id="fund-panel-card" role="tabpanel" aria-labelledby="fund-tab-card">
          <form
            className="space-y-5"
            onSubmit={(e) => {
              e.preventDefault();
              if (q) submit.run();
            }}
          >
            <AmountChipGroup
              label="Amount to add"
              amounts={CHIPS}
              value={amount}
              onChange={(a) => {
                setOther(false);
                setAmount(a);
              }}
              otherSelected={other}
              onOther={() => setOther(true)}
            />
            {other && (
              <Input
                label="Amount (₦)"
                inputMode="decimal"
                autoFocus
                value={otherText}
                onChange={(e) => setOtherText(e.target.value)}
                error={typed.error || rangeError || submit.fields.amount}
                hint={`Between ${formatNaira(limits.minFunding)} and ${formatNaira(limits.maxFunding)}`}
              />
            )}
            {!other && rangeError && <p className="text-sm text-danger">{rangeError}</p>}

            {q && (
              <dl
                className="space-y-2 rounded-input border border-line bg-surface-2 p-4 text-[15px]"
                aria-label="Payment breakdown"
              >
                <div className="flex justify-between">
                  <dt className="text-muted">Added to wallet</dt>
                  <dd>{formatNaira(q.amount)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted">Payment processing fee</dt>
                  <dd>{q.fee ? formatNaira(q.fee) : 'Free'}</dd>
                </div>
                <div className="flex justify-between border-t border-line pt-2 font-heading text-lg font-semibold">
                  <dt>You pay</dt>
                  <dd className="text-primary">{formatNaira(q.gross)}</dd>
                </div>
              </dl>
            )}

            {submit.error && <Callout tone="danger">{submit.error.message}</Callout>}
            <Button type="submit" fullWidth size="lg" loading={submit.pending} disabled={!q}>
              {q ? `Pay ${formatNaira(q.gross)}` : 'Pay'}
            </Button>
            <p className="flex items-center justify-center gap-1.5 text-xs text-muted">
              <Lock className="h-3.5 w-3.5" aria-hidden /> Secured by Paystack. We never see your
              card details.
            </p>
          </form>
        </div>
      ) : (
        <div id="fund-panel-transfer" role="tabpanel" aria-labelledby="fund-tab-transfer">
          <VirtualAccountCard wallet={wallet} />
        </div>
      )}
    </Modal>
  );
}

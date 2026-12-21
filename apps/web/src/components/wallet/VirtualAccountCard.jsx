import { useState } from 'react';
import { Copy, Check, Landmark } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { formatNaira } from '@nine/shared/money';
import { gatewayFee } from '@nine/shared/fees';
import { Button, Callout } from '../ui/index.js';
import { api } from '../../lib/api.js';
import { useSubmit } from '../../lib/useSubmit.js';

/** The user's dedicated bank account for transfers (created on first request). */
export default function VirtualAccountCard({ wallet }) {
  const qc = useQueryClient();
  const [copied, setCopied] = useState(false);
  const va = wallet.virtualAccount;
  const create = useSubmit(async () => {
    await api('/wallet/virtual-account', { method: 'POST' });
    await qc.invalidateQueries({ queryKey: ['wallet'] });
  });
  const rule = wallet.funding.fees.virtual_account;
  const feeNote =
    wallet.funding.bearer === 'customer' && rule
      ? `A transfer fee of ${rule.bps / 100}%${rule.cap ? ` (max ${formatNaira(rule.cap)})` : ''} is deducted — e.g. ${formatNaira(1_000_000)} adds ${formatNaira(1_000_000 - gatewayFee(1_000_000, rule))}.`
      : 'Transfers are credited in full.';

  if (!va) {
    return (
      <div className="space-y-4">
        <p className="text-[15px] text-muted">
          Get a personal account number. Money you transfer to it lands in your wallet
          automatically, usually within a minute.
        </p>
        {create.error && <Callout tone="danger">{create.error.message}</Callout>}
        <Button leftIcon={Landmark} loading={create.pending} onClick={() => create.run()} fullWidth>
          Get my account number
        </Button>
      </div>
    );
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(va.accountNumber);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked: the number is still selectable */
    }
  };
  return (
    <div className="space-y-4">
      <div className="rounded-input border border-primary/40 bg-primary/5 p-4">
        <p className="text-sm text-muted">{va.bankName}</p>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
          <p
            className="select-all font-heading text-3xl font-bold tracking-wider"
            aria-label={`Account number ${va.accountNumber.split('').join(' ')}`}
          >
            {va.accountNumber}
          </p>
          <Button variant="outline" size="sm" leftIcon={copied ? Check : Copy} onClick={copy}>
            {copied ? 'Copied' : 'Copy'}
          </Button>
        </div>
        <p className="mt-1 text-[15px]">{va.accountName}</p>
      </div>
      <p className="text-sm text-muted" aria-live="polite">
        {feeNote}
      </p>
    </div>
  );
}

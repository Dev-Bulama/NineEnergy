import { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  XCircle,
  Copy,
  Check,
  Download,
  RefreshCw,
  Repeat,
} from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import {
  Card,
  Button,
  Callout,
  Skeleton,
  StatusBadge,
  useToast,
} from '../../components/ui/index.js';
import { api, apiDownload } from '../../lib/api.js';
import { useTransaction, formatToken, PENDING } from '../../lib/purchases.js';
import { formatLagos } from '../../lib/wallet.js';
import { useSubmit } from '../../lib/useSubmit.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';
import { cn } from '../../lib/cn.js';
import { InlineSlot } from '../../components/content/Banners.jsx';

const HEAD = {
  successful: { icon: CheckCircle2, tone: 'text-success', title: 'Payment successful' },
  pending: { icon: Clock, tone: 'text-warning', title: 'Payment processing' },
  failed: { icon: XCircle, tone: 'text-danger', title: 'Payment failed' },
  reversed: { icon: XCircle, tone: 'text-muted', title: 'Payment reversed' },
};

function CopyButton({ value, label }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          /* clipboard blocked */
        }
      }}
      className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-sm hover:border-primary"
      aria-label={`Copy ${label}`}
    >
      {done ? (
        <Check className="h-4 w-4 text-success" aria-hidden />
      ) : (
        <Copy className="h-4 w-4" aria-hidden />
      )}
      {done ? 'Copied' : 'Copy'}
    </button>
  );
}

export default function TransactionDetail() {
  const { reference } = useParams();
  const location = useLocation();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useTransaction(reference);
  useDocumentMeta('Receipt | The Nine Energy');

  const requery = useSubmit(async () => {
    const r = await api(`/transactions/${reference}/requery`, { method: 'POST' });
    qc.setQueryData(['transaction', reference], (old) => ({
      transaction: { ...old?.transaction, ...r.transaction },
    }));
    qc.invalidateQueries({ queryKey: ['wallet'] });
    if (PENDING.includes(r.transaction.status))
      toast.info('Still processing. We’ll keep checking.');
    return r;
  });
  const download = useSubmit(() =>
    apiDownload(`/transactions/${reference}/receipt`, 'receipt.pdf'),
  );

  if (q.isPending) return <Skeleton className="mx-auto h-[32rem] max-w-2xl" />;
  if (q.isError)
    return (
      <Callout tone="danger" className="mx-auto max-w-2xl">
        {q.error.status === 404
          ? 'We couldn’t find that transaction.'
          : 'We couldn’t load this transaction. Refresh to try again.'}
      </Callout>
    );

  const t = q.data.transaction;
  const pending = PENDING.includes(t.status);
  const head = HEAD[pending ? 'pending' : t.status] || HEAD.pending;
  const token = t.secrets?.token;
  const cards = t.secrets?.cards || [];
  const repeat = new URLSearchParams({ service: t.service.code, beneficiary: t.beneficiary });
  if (t.service.category === 'airtime' || t.service.category === 'electricity-bill')
    repeat.set('amount', String(t.amount));

  const rows = [
    [
      'Service',
      `${t.service.shortName}${t.variation && t.variation !== t.service.shortName ? ` · ${t.variation}` : ''}`,
    ],
    ['Beneficiary', t.beneficiary],
    t.customerName && ['Customer', t.customerName],
    t.customerAddress && ['Address', t.customerAddress],
    t.units && ['Units', t.units],
    t.quantity > 1 && ['Quantity', t.quantity],
    ['Amount', formatNaira(t.amount)],
    t.fee > 0 && ['Service fee', formatNaira(t.fee)],
    t.discount - (t.promoDiscount || 0) > 0 && [
      'Discount',
      `−${formatNaira(t.discount - (t.promoDiscount || 0))}`,
    ],
    t.promoDiscount > 0 && ['Promo code', `−${formatNaira(t.promoDiscount)}`],
    ['Total paid', formatNaira(t.total)],
    t.cashback > 0 && ['Cashback', `+${formatNaira(t.cashback)} to your wallet`],
    ['Reference', t.reference],
    ['Date', formatLagos(t.createdAt)],
  ].filter(Boolean);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link
        to="/app/transactions"
        className="inline-flex items-center gap-2 text-sm text-muted hover:text-white"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden /> All transactions
      </Link>

      <Card className="space-y-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <head.icon className={cn('h-14 w-14', head.tone)} aria-hidden />
          <h1 className="font-heading text-2xl font-bold">{head.title}</h1>
          <p className="font-heading text-4xl font-bold tabular-nums text-primary">
            {formatNaira(t.total)}
          </p>
          <StatusBadge status={pending ? 'pending' : t.status} />
          {t.message && <p className="max-w-md text-[15px] text-muted">{t.message}</p>}
          {location.state?.fresh && t.status === 'successful' && !token && (
            <p className="text-[15px] text-muted">A receipt has been sent to your email.</p>
          )}
        </div>

        {token && (
          <section
            aria-labelledby="token-h"
            className="rounded-card border border-primary/50 bg-primary/10 p-5 text-center"
          >
            <h2 id="token-h" className="text-sm font-semibold uppercase tracking-wide text-primary">
              Your electricity token
            </h2>
            <p
              className="mt-2 break-all font-mono text-2xl font-bold tracking-wider sm:text-3xl"
              data-testid="token"
            >
              {/* Groups never split across lines on narrow screens. */}
              {formatToken(token)
                .split('-')
                .map((g, i, all) => (
                  <span key={i} className="inline-block whitespace-nowrap">
                    {g}
                    {i < all.length - 1 ? '-' : ''}
                  </span>
                ))}
            </p>
            {t.units && (
              <p className="mt-1 text-sm text-muted">
                {/[a-z]/i.test(String(t.units)) ? t.units : `${t.units} units`}
              </p>
            )}
            <div className="mt-3 flex justify-center">
              <CopyButton value={token} label="token" />
            </div>
          </section>
        )}

        {cards.length > 0 && (
          <section aria-labelledby="pins-h" className="space-y-3">
            <h2 id="pins-h" className="font-heading text-lg font-semibold">
              Your PINs
            </h2>
            <ul className="space-y-2">
              {cards.map((c, i) => (
                <li
                  key={`${c.serial}-${i}`}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-input border border-line p-3"
                >
                  <span>
                    <span className="block font-mono text-lg font-semibold">{c.pin}</span>
                    {c.serial && <span className="text-sm text-muted">Serial {c.serial}</span>}
                  </span>
                  <CopyButton value={c.pin} label={`PIN ${i + 1}`} />
                </li>
              ))}
            </ul>
          </section>
        )}

        <dl className="divide-y divide-line rounded-card border border-line">
          {rows.map(([k, v]) => (
            <div key={k} className="flex items-start justify-between gap-4 px-4 py-3">
              <dt className="text-[15px] text-muted">{k}</dt>
              <dd className="min-w-0 break-words text-right font-medium">{v}</dd>
            </div>
          ))}
        </dl>

        {requery.error && <Callout tone="danger">{requery.error.message}</Callout>}
        <div className="flex flex-col gap-3 sm:flex-row">
          {pending && (
            <Button
              variant="secondary"
              leftIcon={RefreshCw}
              loading={requery.pending}
              onClick={() => requery.run()}
              className="flex-1"
            >
              Check status
            </Button>
          )}
          {t.status === 'successful' && (
            <Button
              variant="secondary"
              leftIcon={Download}
              loading={download.pending}
              onClick={() => download.run()}
              className="flex-1"
            >
              Download receipt
            </Button>
          )}
          <Button
            as={Link}
            to={`/app/buy/${t.service.category}?${repeat}`}
            leftIcon={Repeat}
            className="flex-1"
          >
            Buy again
          </Button>
        </div>
        <p className="text-center text-sm text-muted">
          Something not right?{' '}
          <Link
            to={`/app/support/new?transaction=${encodeURIComponent(t.reference)}`}
            className="font-medium text-primary hover:underline"
          >
            Report an issue
          </Link>
        </p>
      </Card>
      {t.status === 'successful' && (
        <InlineSlot slot={location.state?.fresh ? 'purchase_success' : 'receipt'} />
      )}
    </div>
  );
}

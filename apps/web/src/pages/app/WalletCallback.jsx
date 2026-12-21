import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, XCircle, Clock } from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import { Card, Button, Spinner } from '../../components/ui/index.js';
import { api } from '../../lib/api.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';

const DELAYS = [0, 1500, 3000, 5000, 8000];

/**
 * Paystack returns here after checkout (?reference=…). We ask the API to verify with Paystack
 * (the webhook may already have credited the wallet), retrying briefly while it is pending.
 */
export default function WalletCallback() {
  useDocumentMeta('Payment status | The Nine Energy');
  const [params] = useSearchParams();
  const reference = params.get('reference') || params.get('trxref');
  const qc = useQueryClient();
  const [state, setState] = useState({ phase: 'checking' });

  useEffect(() => {
    if (!reference) {
      setState({ phase: 'error', message: 'Missing payment reference.' });
      return undefined;
    }
    let cancelled = false;
    (async () => {
      for (const ms of DELAYS) {
        await new Promise((r) => setTimeout(r, ms));
        if (cancelled) return;
        try {
          const res = await api(`/wallet/fundings/${encodeURIComponent(reference)}/verify`, {
            method: 'POST',
          });
          if (res.funding.status !== 'pending' && res.funding.status !== 'initiated') {
            qc.invalidateQueries({ queryKey: ['wallet'] });
            setState({ phase: 'done', ...res });
            return;
          }
        } catch (e) {
          setState({
            phase: 'error',
            message: e.status === 404 ? 'We couldn’t find that payment.' : e.message,
          });
          return;
        }
      }
      if (!cancelled) setState({ phase: 'pending' });
    })();
    return () => {
      cancelled = true;
    };
  }, [reference, qc]);

  const f = state.funding;
  const view =
    state.phase === 'checking'
      ? {
          icon: <Spinner className="h-12 w-12" />,
          title: 'Confirming your payment…',
          text: 'This usually takes a few seconds.',
        }
      : state.phase === 'done' && f.status === 'successful'
        ? {
            icon: <CheckCircle2 className="h-14 w-14 text-success" aria-hidden />,
            title: `${formatNaira(f.amount)} added to your wallet`,
            text: `New balance: ${formatNaira(state.balance)}`,
          }
        : state.phase === 'done' && f.status === 'review'
          ? {
              icon: <Clock className="h-14 w-14 text-warning" aria-hidden />,
              title: 'Payment under review',
              text: 'We received your payment but need to check it. We’ll update your wallet shortly — no need to pay again.',
            }
          : state.phase === 'pending'
            ? {
                icon: <Clock className="h-14 w-14 text-warning" aria-hidden />,
                title: 'Still waiting for confirmation',
                text: 'If you completed the payment, your wallet will be credited automatically within a few minutes.',
              }
            : {
                icon: <XCircle className="h-14 w-14 text-danger" aria-hidden />,
                title: state.phase === 'error' ? 'Something went wrong' : 'Payment not completed',
                text: state.message || f?.failureReason || 'No money was taken. You can try again.',
              };

  return (
    <div className="mx-auto max-w-lg py-8">
      <Card className="flex flex-col items-center gap-4 p-8 text-center">
        {view.icon}
        <h1 className="font-heading text-2xl font-bold" aria-live="polite">
          {view.title}
        </h1>
        <p className="text-muted">{view.text}</p>
        {reference && <p className="font-mono text-sm text-muted">Ref: {reference}</p>}
        {state.phase !== 'checking' && (
          <Button as={Link} to="/app/wallet" className="mt-2">
            Back to wallet
          </Button>
        )}
      </Card>
    </div>
  );
}

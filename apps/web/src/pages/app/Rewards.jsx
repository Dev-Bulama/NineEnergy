import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { formatNaira } from '@nine/shared/money';
import { Sparkles } from 'lucide-react';
import {
  Button,
  Callout,
  Card,
  EmptyState,
  Input,
  Skeleton,
  useToast,
} from '../../components/ui/index.js';
import { api } from '../../lib/api.js';
import { useSubmit } from '../../lib/useSubmit.js';
import { formatLagos } from '../../lib/wallet.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';

const TYPE = { earn: 'Earned', redeem: 'Used', reverse: 'Taken back' };

/** Loyalty points: balance, what they're worth, turning them into wallet credit. */
export default function Rewards() {
  useDocumentMeta('Rewards | The Nine Energy');
  const qc = useQueryClient();
  const toast = useToast();
  const [points, setPoints] = useState('');
  const q = useQuery({
    queryKey: ['loyalty'],
    queryFn: ({ signal }) => api('/me/loyalty', { signal }),
  });
  const redeem = useSubmit(async () => {
    const out = await api('/me/loyalty/redeem', {
      method: 'POST',
      body: { points: Number(points) },
    });
    qc.setQueryData(['loyalty'], out.summary);
    qc.invalidateQueries({ queryKey: ['wallet'] });
    setPoints('');
    toast.success(`${formatNaira(out.value)} added to your wallet`);
  });

  if (q.isPending) return <Skeleton className="mx-auto h-80 max-w-3xl" />;
  if (q.isError) return <Callout tone="danger">{q.error.message}</Callout>;
  const d = q.data;
  if (!d.enabled)
    return (
      <div className="mx-auto max-w-3xl">
        <EmptyState
          as="h1"
          icon={Sparkles}
          title="Rewards aren’t available yet"
          description="We’ll let you know when they launch."
        />
      </div>
    );
  const value = Number(points) > 0 ? Number(points) * d.pointValue : 0;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="font-heading text-3xl font-bold">Rewards</h1>
        <p className="mt-2 text-muted">
          Earn {d.pointsPer100Naira} {d.pointsPer100Naira === 1 ? 'point' : 'points'} for every ₦100
          you spend on utilities. Each point is worth {formatNaira(d.pointValue)} in your wallet.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <p className="text-sm text-muted">Your points</p>
          <p
            className="mt-1 font-heading text-4xl font-bold tabular-nums"
            data-testid="points-balance"
          >
            {d.balance.toLocaleString('en-NG')}
          </p>
          <p className="mt-1 text-sm text-muted">Worth {formatNaira(d.worth)}</p>
        </Card>
        <Card>
          <form
            className="space-y-4"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              redeem.run();
            }}
          >
            {redeem.error && !redeem.fields.points && (
              <Callout tone="danger">{redeem.error.message}</Callout>
            )}
            <Input
              label="Points to use"
              inputMode="numeric"
              value={points}
              onChange={(e) => setPoints(e.target.value.replace(/\D/g, '').slice(0, 9))}
              hint={
                value
                  ? `You’ll get ${formatNaira(value)}`
                  : `At least ${d.minRedeem.toLocaleString('en-NG')} points`
              }
              error={redeem.fields.points}
            />
            <Button type="submit" loading={redeem.pending} disabled={!points}>
              Add to wallet
            </Button>
          </form>
        </Card>
      </div>
      <section aria-labelledby="history-heading" className="space-y-3">
        <h2 id="history-heading" className="font-heading text-xl font-semibold">
          History
        </h2>
        {d.history.length === 0 ? (
          <p className="text-muted">
            No points yet.{' '}
            <Link to="/app/services" className="text-primary underline">
              Buy something
            </Link>{' '}
            to start earning.
          </p>
        ) : (
          <Card padded={false}>
            <ul className="divide-y divide-line">
              {d.history.map((h) => (
                <li key={h.id} className="flex items-center gap-3 p-4 sm:px-5">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{TYPE[h.type]}</span>
                    <span className="block truncate text-sm text-muted">
                      {h.description} · {formatLagos(h.createdAt)}
                    </span>
                  </span>
                  <span
                    className={`tabular-nums font-semibold ${h.points > 0 ? 'text-success' : ''}`}
                  >
                    {h.points > 0 ? '+' : '−'}
                    {Math.abs(h.points).toLocaleString('en-NG')}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>
    </div>
  );
}

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Landmark, TrendingUp, Coins, ShieldAlert } from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import { Card, Button, Callout, Skeleton, Sparkline, Badge } from '../../../components/ui/index.js';
import { api } from '../../../lib/api.js';
import { formatLagos } from '../../../lib/wallet.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';
import { AdminError } from './VtpassLayout.jsx';

export default function Overview() {
  useDocumentMeta('VTpass | Admin');
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['admin', 'vtpass', 'overview'],
    queryFn: () => api('/admin/vtpass/overview'),
    retry: false,
  });
  const refresh = useSubmit(async () => {
    const d = await api('/admin/vtpass/overview?refresh=1');
    qc.setQueryData(['admin', 'vtpass', 'overview'], d);
  });

  if (q.isPending) return <Skeleton className="h-64" />;
  if (q.isError) return <AdminError error={q.error} />;
  const o = q.data;
  const coverage = o.floatCoverage == null ? '—' : `${o.floatCoverage.toFixed(2)}×`;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.3fr_1fr] [&>*]:min-w-0">
        <Card className="relative overflow-hidden" aria-labelledby="bal-h">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p id="bal-h" className="flex items-center gap-2 text-muted">
                <Landmark className="h-4 w-4" aria-hidden /> VTpass wallet balance
              </p>
              <p
                className="mt-2 font-heading text-4xl font-bold tabular-nums md:text-5xl"
                data-testid="vtpass-balance"
              >
                {o.balance == null ? '—' : formatNaira(o.balance)}
              </p>
              <p className="mt-1 text-sm text-muted">
                {o.refreshedAt ? `Updated ${formatLagos(o.refreshedAt)}` : 'Not checked yet'}
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={RefreshCw}
              loading={refresh.pending}
              onClick={() => refresh.run()}
            >
              Refresh
            </Button>
          </div>
          {o.trend.length > 1 && (
            <Sparkline
              data={o.trend.map((t) => t.balance)}
              width={480}
              height={64}
              className="mt-5 h-16 w-full"
            />
          )}
          {(o.error || refresh.error) && (
            <Callout tone="warning" className="mt-4">
              {refresh.error?.message || o.error}
            </Callout>
          )}
        </Card>

        <Card aria-labelledby="float-h">
          <p id="float-h" className="flex items-center gap-2 text-muted">
            <ShieldAlert className="h-4 w-4" aria-hidden /> Float coverage
          </p>
          <p className="mt-2 font-heading text-4xl font-bold tabular-nums">{coverage}</p>
          <p className="mt-1 text-sm text-muted">
            VTpass balance ÷ customer wallets ({formatNaira(o.walletsTotal)})
          </p>
          {o.floatWarning ? (
            <Callout tone="danger" className="mt-4">
              Below {o.floatWarningRatio}×. Top up VTpass so customer purchases don’t fail.
            </Callout>
          ) : (
            <Badge tone="success" className="mt-4">
              Healthy (target {o.floatWarningRatio}×)
            </Badge>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ['Spent today', o.spent.today],
          ['Last 7 days', o.spent.week],
          ['Last 30 days', o.spent.month],
        ].map(([label, s]) => (
          <Card key={label}>
            <p className="flex items-center gap-2 text-sm text-muted">
              <TrendingUp className="h-4 w-4" aria-hidden /> {label}
            </p>
            <p className="mt-2 font-heading text-2xl font-bold tabular-nums">
              {formatNaira(s.cost)}
            </p>
            <p className="mt-1 text-sm text-muted">
              {s.count} orders · sales {formatNaira(s.sales)} · profit {formatNaira(s.profit)}
            </p>
          </Card>
        ))}
        <Card>
          <p className="flex items-center gap-2 text-sm text-muted">
            <Coins className="h-4 w-4" aria-hidden /> Commission earned
          </p>
          <p className="mt-2 font-heading text-2xl font-bold tabular-nums text-success">
            {formatNaira(o.commissionTotal)}
          </p>
          <p className="mt-1 text-sm text-muted">All successful orders</p>
        </Card>
      </div>
    </div>
  );
}

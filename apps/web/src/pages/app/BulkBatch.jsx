import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { formatNaira } from '@nine/shared/money';
import { ArrowLeft, Download, Square } from 'lucide-react';
import {
  Badge,
  Button,
  Callout,
  Card,
  DataTable,
  Input,
  Modal,
  Skeleton,
  StatusBadge,
  useToast,
} from '../../components/ui/index.js';
import { api, apiDownload } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useSubmit } from '../../lib/useSubmit.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';
import { useWallet } from '../../lib/wallet.js';

const BATCH = {
  draft: ['Check and confirm', 'info'],
  queued: ['Starting', 'warning'],
  processing: ['Buying', 'warning'],
  completed: ['Finished', 'success'],
  cancelled: ['Stopped', 'neutral'],
};
const ROW_LABEL = { ready: 'Ready', invalid: 'Won’t buy', skipped: 'Skipped' };

export function BatchBadge({ status }) {
  const [label, tone] = BATCH[status] || [status, 'neutral'];
  return <Badge tone={tone}>{label}</Badge>;
}

function RowStatus({ status }) {
  if (ROW_LABEL[status])
    return <Badge tone={status === 'invalid' ? 'danger' : 'neutral'}>{ROW_LABEL[status]}</Badge>;
  return <StatusBadge status={status} />;
}

/** One bulk batch: preview → confirm with PIN → live progress → results. */
export default function BulkBatch() {
  const { id } = useParams();
  useDocumentMeta('Bulk purchase | The Nine Energy');
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [pinOpen, setPinOpen] = useState(false);
  const [pin, setPin] = useState('');
  const [filter, setFilter] = useState('all');
  const key = ['bulk', id];
  // Poll while the batch is buying. Worked out on every render so a confirm starts it.
  const cachedStatus = qc.getQueryData(key)?.batch.status;
  const q = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api(`/bulk/${id}`, { signal }),
    refetchInterval: ['queued', 'processing'].includes(cachedStatus) ? 2000 : false,
  });
  const wallet = useWallet();
  const confirm = useSubmit(async () => {
    const out = await api(`/bulk/${id}/confirm`, { method: 'POST', body: { pin } });
    qc.setQueryData(key, out);
    qc.invalidateQueries({ queryKey: ['wallet'] });
    setPinOpen(false);
    setPin('');
  });
  const stop = useSubmit(async () => {
    const out = await api(`/bulk/${id}/cancel`, { method: 'POST' });
    qc.setQueryData(key, out);
    toast.success('Stopped. Rows already bought aren’t affected.');
  });
  const discard = useSubmit(async () => {
    await api(`/bulk/${id}`, { method: 'DELETE' });
    navigate('/app/bulk');
  });
  const download = useSubmit(async () => {
    await apiDownload(`/bulk/${id}/results.csv`, 'bulk-results.csv');
  });

  if (q.isPending) return <Skeleton className="mx-auto h-96 max-w-4xl" />;
  if (q.isError)
    return (
      <div className="mx-auto max-w-4xl">
        <Callout tone="danger">{q.error.message}</Callout>
      </div>
    );
  const b = q.data.batch;
  const c = b.counts;
  const draft = b.status === 'draft';
  const running = ['queued', 'processing'].includes(b.status);
  const done = c.successful + c.pending + c.failed + (c.skipped || 0);
  const balance = Number(wallet.data?.balance ?? NaN);
  const short = draft && Number.isFinite(balance) && balance < b.total;
  const rows = b.items
    .filter((i) =>
      filter === 'all'
        ? true
        : filter === 'problems'
          ? ['invalid', 'failed'].includes(i.status)
          : i.status === filter,
    )
    .map((i) => ({ ...i, id: i.line }));
  const pinError = ['PIN_INVALID', 'PIN_LOCKED', 'PIN_NOT_SET'].includes(confirm.error?.code)
    ? confirm.error.message
    : null;

  const columns = [
    { key: 'line', header: 'Row', render: (i) => <span className="tabular-nums">{i.line}</span> },
    {
      key: 'phone',
      header: 'Number',
      primary: true,
      render: (i) => (
        <span className="block min-w-0">
          <span className="block font-medium tabular-nums">{i.phone || '—'}</span>
          <span className="block text-sm text-muted">
            {i.network || '—'}
            {i.plan ? ` · ${i.plan}` : ''}
          </span>
        </span>
      ),
    },
    {
      key: 'total',
      header: 'Price',
      align: 'right',
      render: (i) =>
        i.total == null ? '—' : <span className="tabular-nums">{formatNaira(i.total)}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (i) => (
        <span className="block">
          <RowStatus status={i.status} />
          {i.error && <span className="mt-1 block text-sm text-muted">{i.error}</span>}
          {i.reference && (
            <Link
              to={`/app/transactions/${i.reference}`}
              className="mt-1 block text-sm text-primary underline"
            >
              {i.reference}
            </Link>
          )}
        </span>
      ),
    },
  ];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Button as={Link} to="/app/bulk" variant="ghost" size="sm" leftIcon={ArrowLeft}>
        Bulk purchase
      </Button>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-heading text-3xl font-bold">
            {b.category === 'airtime' ? 'Bulk airtime' : 'Bulk data'}
          </h1>
          <p className="mt-1 text-muted">{b.fileName || 'Uploaded rows'}</p>
        </div>
        <BatchBadge status={b.status} />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <p className="text-sm text-muted">{draft ? 'Will buy' : 'Rows'}</p>
          <p className="mt-1 font-heading text-2xl font-bold tabular-nums">
            {draft ? b.rowsValid : `${done} of ${b.rowsValid}`}
          </p>
          {draft && c.invalid > 0 && (
            <p className="mt-1 text-sm text-danger">
              {c.invalid} {c.invalid === 1 ? 'row' : 'rows'} can’t be bought
            </p>
          )}
        </Card>
        <Card>
          <p className="text-sm text-muted">{draft ? 'Total' : 'Spent'}</p>
          <p className="mt-1 font-heading text-2xl font-bold tabular-nums">
            {formatNaira(draft ? b.total : b.spent)}
          </p>
          {draft && Number.isFinite(balance) && (
            <p className="mt-1 text-sm text-muted">Wallet: {formatNaira(balance)}</p>
          )}
        </Card>
        <Card>
          <p className="text-sm text-muted">Results</p>
          <p className="mt-1 text-sm leading-7">
            <span className="text-success">{c.successful} delivered</span> ·{' '}
            <span className="text-warning">{c.pending} pending</span> ·{' '}
            <span className="text-danger">{c.failed} failed</span>
          </p>
        </Card>
      </div>

      {running && (
        <div aria-live="polite">
          <div
            className="h-2 overflow-hidden rounded-full bg-surface-3"
            role="progressbar"
            aria-label="Bulk purchase progress"
            aria-valuemin={0}
            aria-valuemax={b.rowsValid}
            aria-valuenow={done}
          >
            <div
              className="h-full rounded-full bg-primary transition-[width]"
              style={{ width: `${b.rowsValid ? (done / b.rowsValid) * 100 : 0}%` }}
            />
          </div>
          <p className="mt-2 text-sm text-muted">
            Buying… you can leave this page. We’ll notify you when it finishes.
          </p>
        </div>
      )}

      {draft && short && (
        <Callout tone="warning" title="Not enough in your wallet">
          This batch costs {formatNaira(b.total)}. Fund your wallet with at least{' '}
          {formatNaira(b.total - balance)} more, then confirm.
        </Callout>
      )}
      {stop.error && <Callout tone="danger">{stop.error.message}</Callout>}

      <div className="flex flex-wrap gap-2">
        {draft && (
          <>
            <Button onClick={() => setPinOpen(true)} disabled={!b.rowsValid || short}>
              Buy {b.rowsValid} for {formatNaira(b.total)}
            </Button>
            {short && (
              <Button as={Link} to="/app/wallet" variant="secondary">
                Fund wallet
              </Button>
            )}
            <Button variant="ghost" loading={discard.pending} onClick={() => discard.run()}>
              Discard
            </Button>
          </>
        )}
        {running && (
          <Button
            variant="secondary"
            leftIcon={Square}
            loading={stop.pending}
            onClick={() => stop.run()}
          >
            Stop
          </Button>
        )}
        {!draft && (
          <Button
            variant="secondary"
            leftIcon={Download}
            loading={download.pending}
            onClick={() => download.run()}
          >
            Download results
          </Button>
        )}
      </div>

      <Card padded={false} className="space-y-4 p-4">
        <div role="group" aria-label="Show rows" className="flex flex-wrap gap-2">
          {[
            ['all', 'All'],
            ['problems', 'Problems'],
            ['successful', 'Delivered'],
            ['pending', 'Pending'],
          ].map(([v, l]) => (
            <Button
              key={v}
              size="sm"
              variant={filter === v ? 'primary' : 'secondary'}
              aria-pressed={filter === v}
              onClick={() => setFilter(v)}
            >
              {l}
            </Button>
          ))}
        </div>
        <DataTable
          caption="Rows"
          columns={columns}
          rows={rows}
          empty={{ title: 'No rows here', description: 'Try another filter.' }}
        />
      </Card>

      <Modal
        open={pinOpen}
        onClose={() => !confirm.pending && setPinOpen(false)}
        size="sm"
        title="Enter your PIN"
        description={`Buy ${b.rowsValid} ${b.category} top-ups for ${formatNaira(b.total)}`}
        dismissible={!confirm.pending}
      >
        {!user?.hasPin ? (
          <div className="space-y-4">
            <Callout tone="warning">Set a 4-digit transaction PIN first.</Callout>
            <Button as={Link} to="/app/settings/security#pin" className="w-full">
              Set PIN
            </Button>
          </div>
        ) : (
          <form
            className="space-y-5"
            onSubmit={(e) => {
              e.preventDefault();
              if (pin.length === 4) confirm.run().then(() => setPin(''));
            }}
          >
            {confirm.error && !pinError && <Callout tone="danger">{confirm.error.message}</Callout>}
            <Input
              label="Transaction PIN"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={4}
              autoFocus
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="••••"
              error={pinError}
              inputClassName="text-center font-heading text-2xl tracking-[0.6em] placeholder:tracking-[0.6em]"
            />
            <Button
              type="submit"
              className="w-full"
              loading={confirm.pending}
              disabled={pin.length !== 4}
            >
              Confirm and buy
            </Button>
          </form>
        )}
      </Modal>
    </div>
  );
}

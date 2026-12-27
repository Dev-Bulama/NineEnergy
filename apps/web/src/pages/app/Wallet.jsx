import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Eye, EyeOff, Plus, Download, ArrowDownLeft, ArrowUpRight, Landmark } from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import {
  Card,
  SectionTitle,
  Button,
  Select,
  Input,
  DataTable,
  Callout,
  Skeleton,
  Badge,
} from '../../components/ui/index.js';
import FundWalletModal from '../../components/wallet/FundWalletModal.jsx';
import VirtualAccountCard from '../../components/wallet/VirtualAccountCard.jsx';
import {
  useWallet,
  useWalletHistory,
  readHidden,
  writeHidden,
  lagosToday,
  formatLagos,
} from '../../lib/wallet.js';
import { apiDownload } from '../../lib/api.js';
import { useBootstrap } from '../../lib/queries.js';
import { useSubmit } from '../../lib/useSubmit.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';
import { cn } from '../../lib/cn.js';

const TYPES = [
  ['', 'All activity'],
  ['funding', 'Wallet funding'],
  ['purchase', 'Purchases'],
  ['refund', 'Refunds'],
  ['manual_credit', 'Credits'],
  ['manual_debit', 'Debits'],
  ['reversal', 'Reversals'],
  ['bonus', 'Bonuses'],
];
const PAGE_SIZE = 10;

function Amount({ row }) {
  const credit = row.direction === 'credit';
  return (
    <span className={cn('font-medium tabular-nums', credit ? 'text-success' : 'text-white')}>
      {credit ? '+' : '−'}
      {formatNaira(Math.abs(row.amount))}
    </span>
  );
}

export default function Wallet() {
  useDocumentMeta('Wallet | The Nine Energy');
  const wallet = useWallet();
  const withdrawals = useBootstrap().data?.features?.withdrawals;
  const [hidden, setHidden] = useState(readHidden);
  // ?fund=1 (dashboard “Fund wallet”) opens the funding dialog straight away.
  const [fundOpen, setFundOpen] = useState(
    () => new URLSearchParams(window.location.search).get('fund') === '1',
  );
  const [filters, setFilters] = useState({ type: '', page: 1 });
  const history = useWalletHistory({ ...filters, pageSize: PAGE_SIZE });
  const [range, setRange] = useState({ from: lagosToday(-30), to: lagosToday() });
  const exportSubmit = useSubmit((format) =>
    apiDownload(
      `/wallet/statement?from=${range.from}&to=${range.to}&format=${format}`,
      `statement.${format}`,
    ),
  );

  const toggleHidden = () => {
    setHidden((h) => {
      writeHidden(!h);
      return !h;
    });
  };

  if (wallet.isError)
    return <Callout tone="danger">We couldn’t load your wallet. Refresh to try again.</Callout>;
  const w = wallet.data;
  const totalPages = history.data ? Math.max(1, Math.ceil(history.data.total / PAGE_SIZE)) : 1;

  const columns = [
    {
      key: 'label',
      header: 'Activity',
      primary: true,
      render: (r) => (
        <span className="flex items-center gap-3">
          <span
            aria-hidden
            className={cn(
              'grid h-9 w-9 shrink-0 place-items-center rounded-full',
              r.direction === 'credit' ? 'bg-success/15 text-success' : 'bg-white/10 text-white',
            )}
          >
            {r.direction === 'credit' ? (
              <ArrowDownLeft className="h-4 w-4" />
            ) : (
              <ArrowUpRight className="h-4 w-4" />
            )}
          </span>
          <span className="min-w-0">
            <span className="block font-medium">{r.label}</span>
            <span className="block truncate text-sm text-muted">{r.description}</span>
          </span>
        </span>
      ),
    },
    {
      key: 'reference',
      header: 'Reference',
      hideOnMobile: true,
      render: (r) => <span className="font-mono text-sm text-muted">{r.reference}</span>,
    },
    {
      key: 'createdAt',
      header: 'Date',
      render: (r) => <span className="text-sm">{formatLagos(r.createdAt)}</span>,
    },
    { key: 'amount', header: 'Amount', align: 'right', render: (r) => <Amount row={r} /> },
    {
      key: 'balanceAfter',
      header: 'Balance',
      align: 'right',
      hideOnMobile: true,
      render: (r) => (
        <span className="tabular-nums text-muted">
          {hidden ? '₦ ••••' : formatNaira(r.balanceAfter)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-8">
      <h1 className="font-heading text-3xl font-bold">Wallet</h1>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.4fr_1fr] [&>*]:min-w-0">
        <Card className="relative overflow-hidden">
          <div
            aria-hidden
            className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-primary/10 blur-3xl"
          />
          <div className="flex items-center justify-between gap-4">
            <p className="text-muted">Wallet balance</p>
            {w && w.status !== 'active' && <Badge tone="danger">Frozen</Badge>}
          </div>
          <div className="mt-2 flex items-center gap-3">
            {w ? (
              <p
                className="font-heading text-4xl font-bold tabular-nums md:text-5xl"
                data-testid="wallet-balance"
              >
                {hidden ? '₦ ••••••' : formatNaira(w.balance)}
              </p>
            ) : (
              <Skeleton className="h-12 w-56" />
            )}
            <button
              type="button"
              onClick={toggleHidden}
              aria-pressed={hidden}
              aria-label={hidden ? 'Show balance' : 'Hide balance'}
              className="rounded-full p-2 text-muted hover:bg-white/10 hover:text-white"
            >
              {hidden ? (
                <Eye className="h-5 w-5" aria-hidden />
              ) : (
                <EyeOff className="h-5 w-5" aria-hidden />
              )}
            </button>
          </div>
          <div className="mt-6 flex flex-wrap gap-3">
            <Button
              leftIcon={Plus}
              onClick={() => setFundOpen(true)}
              disabled={!w || w.status !== 'active'}
            >
              Fund wallet
            </Button>
            {withdrawals && (
              <Button as={Link} to="/app/withdraw" variant="secondary" leftIcon={Landmark}>
                Withdraw earnings
              </Button>
            )}
          </div>
          {w?.status === 'frozen' && (
            <Callout tone="warning" className="mt-4">
              Your wallet is on hold. Contact support to restore it.
            </Callout>
          )}
        </Card>

        {w?.virtualAccountsEnabled && (
          <Card>
            <SectionTitle as="h2">Fund by bank transfer</SectionTitle>
            <VirtualAccountCard wallet={w} />
          </Card>
        )}
      </div>

      <section aria-labelledby="history-h">
        <SectionTitle as="h2" className="flex-wrap">
          <span id="history-h">Wallet history</span>
        </SectionTitle>
        <Card padded={false} className="p-4 md:p-5">
          <div className="mb-4 max-w-xs">
            <Select
              label="Filter activity"
              value={filters.type}
              onChange={(e) => setFilters({ type: e.target.value, page: 1 })}
              options={TYPES.map(([value, label]) => ({ value, label }))}
            />
          </div>
          <DataTable
            caption="Wallet history"
            columns={columns}
            rows={history.data?.items || []}
            loading={history.isPending}
            empty={{
              title: filters.type ? 'No matching activity' : 'No activity yet',
              description: filters.type
                ? 'Try another filter.'
                : 'Fund your wallet to get started.',
            }}
          />
          {history.data && history.data.total > PAGE_SIZE && (
            <nav
              aria-label="History pages"
              className="mt-4 flex items-center justify-between gap-3"
            >
              <Button
                variant="secondary"
                size="sm"
                disabled={filters.page <= 1}
                onClick={() => setFilters((f) => ({ ...f, page: f.page - 1 }))}
              >
                Previous
              </Button>
              <span className="text-sm text-muted">
                Page {filters.page} of {totalPages}
              </span>
              <Button
                variant="secondary"
                size="sm"
                disabled={filters.page >= totalPages}
                onClick={() => setFilters((f) => ({ ...f, page: f.page + 1 }))}
              >
                Next
              </Button>
            </nav>
          )}
        </Card>
      </section>

      <section aria-labelledby="statement-h">
        <SectionTitle as="h2">
          <span id="statement-h">Download statement</span>
        </SectionTitle>
        <Card>
          <form
            className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto_auto] lg:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              exportSubmit.run('pdf');
            }}
          >
            <Input
              label="From"
              type="date"
              value={range.from}
              max={range.to}
              onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))}
              required
              error={exportSubmit.fields.from}
            />
            <Input
              label="To"
              type="date"
              value={range.to}
              min={range.from}
              max={lagosToday()}
              onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))}
              required
            />
            <Button type="submit" leftIcon={Download} loading={exportSubmit.pending}>
              PDF
            </Button>
            <Button
              type="button"
              variant="secondary"
              leftIcon={Download}
              disabled={exportSubmit.pending}
              onClick={() => exportSubmit.run('csv')}
            >
              CSV
            </Button>
          </form>
          {exportSubmit.error && (
            <Callout tone="danger" className="mt-4">
              {exportSubmit.error.message}
            </Callout>
          )}
        </Card>
      </section>

      {w && <FundWalletModal open={fundOpen} onClose={() => setFundOpen(false)} wallet={w} />}
    </div>
  );
}

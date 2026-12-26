import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Download, Search, FileSpreadsheet, AlertTriangle } from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import {
  Card,
  Button,
  Input,
  Select,
  StatusBadge,
  Badge,
  DataTable,
  Callout,
  Toggle,
  useToast,
} from '../../../components/ui/index.js';
import { AdminPage, Pagination, useDebounced } from '../../../components/admin/kit.jsx';
import { useCan, NoPermission } from '../../../components/admin/AdminGate.jsx';
import { api, apiDownload } from '../../../lib/api.js';
import { formatLagos } from '../../../lib/wallet.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';
import { TransactionsTabs } from './TransactionsTabs.jsx';

const STATUS = [
  { value: '', label: 'Any status' },
  { value: 'successful', label: 'Successful' },
  { value: 'open', label: 'Pending or processing' },
  { value: 'failed', label: 'Failed (refunded)' },
  { value: 'reversed', label: 'Refunded after success' },
];
const CATEGORY = [
  { value: '', label: 'All services' },
  { value: 'airtime', label: 'Airtime' },
  { value: 'data', label: 'Data' },
  { value: 'electricity-bill', label: 'Electricity' },
  { value: 'tv-subscription', label: 'TV' },
  { value: 'education', label: 'Exam PINs' },
];
const CHANNEL = [
  { value: '', label: 'All channels' },
  { value: 'web', label: 'Web' },
  { value: 'ios', label: 'iOS' },
  { value: 'android', label: 'Android' },
  { value: 'admin', label: 'Admin' },
];

const KEYS = ['q', 'status', 'category', 'channel', 'from', 'to', 'review', 'user'];

export default function TransactionsList() {
  useDocumentMeta('Transactions | Admin');
  const can = useCan();
  const toast = useToast();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') || '');
  const search = useDebounced(q.trim(), 300);
  const [exporting, setExporting] = useState(null);
  const get = (k) => params.get(k) || '';
  // Older links use status=pending for "stuck" orders: show both pending and processing.
  const status = get('status') === 'pending' ? 'open' : get('status');
  const page = Number(get('page') || 1);
  const filters = Object.fromEntries(
    Object.entries({
      q: search.length >= 2 ? search : '',
      status,
      category: get('category'),
      channel: get('channel'),
      from: get('from'),
      to: get('to'),
      needsReview: get('review') ? '1' : '',
      user: get('user'),
    }).filter(([, v]) => v),
  );
  const qs = new URLSearchParams({ ...filters, page, pageSize: 25 }).toString();
  const list = useQuery({
    queryKey: ['admin', 'transactions', qs],
    queryFn: () => api(`/admin/transactions?${qs}`),
    placeholderData: (p) => p,
    enabled: can('transactions.read'),
    retry: false,
  });
  if (!can('transactions.read')) return <NoPermission />;

  const set = (k, v) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    next.delete('page');
    setParams(next, { replace: true });
  };
  const filtered = KEYS.some((k) => params.get(k));

  const download = async (format) => {
    setExporting(format);
    try {
      const eqs = new URLSearchParams({ ...filters, format }).toString();
      await apiDownload(`/admin/transactions/export?${eqs}`, `transactions.${format}`);
      toast.success('Export downloaded.');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setExporting(null);
    }
  };

  const s = list.data?.summary;
  const columns = [
    {
      key: 'service',
      header: 'Order',
      primary: true,
      render: (t) => (
        <Link
          to={`/admin/transactions/${t.reference}`}
          onClick={(e) => e.stopPropagation()}
          className="block min-w-0 hover:text-primary"
        >
          <span className="flex items-center gap-2 font-medium">
            <span className="truncate">
              {t.service.name}
              {t.variation ? ` · ${t.variation}` : ''}
            </span>
            {t.needsReview && (
              <AlertTriangle className="h-4 w-4 shrink-0 text-warning" aria-label="Needs review" />
            )}
          </span>
          <span className="block truncate font-mono text-xs text-muted">{t.reference}</span>
        </Link>
      ),
    },
    {
      key: 'user',
      header: 'Customer',
      render: (t) => (
        <span className="block min-w-0">
          <span className="block truncate">{t.user.name}</span>
          <span className="block truncate text-xs text-muted">{t.beneficiary}</span>
        </span>
      ),
    },
    {
      key: 'total',
      header: 'Amount',
      align: 'right',
      render: (t) => (
        <span className="tabular-nums">
          {formatNaira(t.total)}
          {t.profit != null && t.status === 'successful' && (
            <span className="block text-xs text-muted">profit {formatNaira(t.profit)}</span>
          )}
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (t) => <StatusBadge status={t.status} /> },
    {
      key: 'channel',
      header: 'Channel',
      hideOnMobile: true,
      render: (t) => <Badge>{t.channel}</Badge>,
    },
    {
      key: 'date',
      header: 'Date',
      hideOnMobile: true,
      render: (t) => (
        <span className="whitespace-nowrap text-sm text-muted">{formatLagos(t.createdAt)}</span>
      ),
    },
  ];

  return (
    <AdminPage
      title="Transactions"
      description="Every order across the platform. Open one to see what VTpass returned."
      actions={
        <>
          <Button variant="secondary" onClick={() => download('csv')} loading={exporting === 'csv'}>
            <Download className="h-4 w-4" aria-hidden /> CSV
          </Button>
          <Button
            variant="secondary"
            onClick={() => download('xlsx')}
            loading={exporting === 'xlsx'}
          >
            <FileSpreadsheet className="h-4 w-4" aria-hidden /> Excel
          </Button>
        </>
      }
    >
      <TransactionsTabs />
      <Card padded={false} className="space-y-4 p-4">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_repeat(5,minmax(0,1fr))]">
          <Input
            label="Search"
            placeholder="Reference, phone, meter, customer"
            leftIcon={Search}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              set('q', e.target.value.trim());
            }}
            onClear={q ? () => (setQ(''), set('q', '')) : undefined}
          />
          <Select
            label="Status"
            options={STATUS}
            value={status}
            onChange={(e) => set('status', e.target.value)}
          />
          <Select
            label="Service"
            options={CATEGORY}
            value={get('category')}
            onChange={(e) => set('category', e.target.value)}
          />
          <Select
            label="Channel"
            options={CHANNEL}
            value={get('channel')}
            onChange={(e) => set('channel', e.target.value)}
          />
          <Input
            label="From"
            type="date"
            value={get('from')}
            max={get('to') || undefined}
            onChange={(e) => set('from', e.target.value)}
          />
          <Input
            label="To"
            type="date"
            value={get('to')}
            min={get('from') || undefined}
            onChange={(e) => set('to', e.target.value)}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-3 text-[15px]">
            <Toggle
              label="Only orders that need review"
              checked={Boolean(get('review'))}
              onChange={(v) => set('review', v ? '1' : '')}
            />
            <span aria-hidden>Only orders that need review</span>
          </label>
          {filtered && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setQ('');
                setParams({}, { replace: true });
              }}
            >
              Clear filters
            </Button>
          )}
        </div>
        {get('user') && (
          <Callout tone="info">
            Showing one customer’s orders.{' '}
            <Link to={`/admin/users/${get('user')}`} className="font-medium underline">
              Open their profile
            </Link>
          </Callout>
        )}
        {s && (
          <dl className="grid grid-cols-2 gap-3 rounded-xl border border-line bg-surface-2 p-4 text-sm sm:grid-cols-3 xl:grid-cols-6">
            {[
              ['Orders', s.count.toLocaleString()],
              ['Sales', formatNaira(s.revenue)],
              ['Profit', formatNaira(s.profit)],
              ['Successful', s.successful.toLocaleString()],
              ['Failed', s.failed.toLocaleString()],
              ['Pending', s.open.toLocaleString()],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-muted">{k}</dt>
                <dd className="font-heading text-lg font-semibold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
        )}
        {list.isError && <Callout tone="danger">{list.error.message}</Callout>}
        <DataTable
          caption="Transactions"
          wide
          columns={columns}
          rows={list.data?.items || []}
          rowKey="reference"
          loading={list.isPending}
          onRowClick={(t) => navigate(`/admin/transactions/${t.reference}`)}
          empty={{
            title: 'No transactions found',
            description: filtered ? 'Try different filters.' : 'Orders will appear here.',
          }}
        />
        {list.data && (
          <Pagination
            page={page}
            pageSize={list.data.pageSize}
            total={list.data.total}
            onPage={(p) => {
              const next = new URLSearchParams(params);
              next.set('page', String(p));
              setParams(next);
            }}
          />
        )}
      </Card>
    </AdminPage>
  );
}

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import {
  Card,
  DataTable,
  Select,
  Input,
  Button,
  Callout,
  StatusBadge,
} from '../../components/ui/index.js';
import { useTransactions, useCatalogue } from '../../lib/purchases.js';
import { formatLagos } from '../../lib/wallet.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';

const PAGE_SIZE = 15;
const STATUSES = [
  ['', 'All statuses'],
  ['successful', 'Successful'],
  ['pending', 'Pending'],
  ['failed', 'Failed'],
  ['reversed', 'Reversed'],
];

export default function Transactions() {
  useDocumentMeta('Transactions | The Nine Energy');
  const navigate = useNavigate();
  const catalogue = useCatalogue();
  const [filters, setFilters] = useState({ status: '', category: '', search: '', page: 1 });
  const [search, setSearch] = useState('');
  const q = useTransactions({ ...filters, pageSize: PAGE_SIZE });
  const totalPages = q.data ? Math.max(1, Math.ceil(q.data.total / PAGE_SIZE)) : 1;
  const update = (patch) => setFilters((f) => ({ ...f, ...patch, page: patch.page ?? 1 }));

  const columns = [
    {
      key: 'service',
      header: 'Service',
      primary: true,
      render: (t) => (
        <span className="min-w-0">
          <span className="block font-medium">
            {t.service.shortName}
            {t.variation ? ` · ${t.variation}` : ''}
          </span>
          <span className="block truncate text-sm text-muted">{t.beneficiary}</span>
        </span>
      ),
    },
    {
      key: 'reference',
      header: 'Reference',
      hideOnMobile: true,
      render: (t) => <span className="font-mono text-sm text-muted">{t.reference}</span>,
    },
    {
      key: 'createdAt',
      header: 'Date',
      render: (t) => <span className="text-sm">{formatLagos(t.createdAt)}</span>,
    },
    { key: 'status', header: 'Status', render: (t) => <StatusBadge status={t.status} /> },
    {
      key: 'total',
      header: 'Amount',
      align: 'right',
      render: (t) => <span className="font-medium tabular-nums">{formatNaira(t.total)}</span>,
    },
  ];

  return (
    <div className="space-y-6">
      <h1 className="font-heading text-3xl font-bold">Transactions</h1>
      {q.isError && (
        <Callout tone="danger">We couldn’t load your transactions. Refresh to try again.</Callout>
      )}
      <Card padded={false} className="p-4 md:p-5">
        <form
          className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_1.5fr]"
          onSubmit={(e) => {
            e.preventDefault();
            update({ search });
          }}
          role="search"
        >
          <Select
            label="Status"
            value={filters.status}
            onChange={(e) => update({ status: e.target.value })}
            options={STATUSES.map(([value, label]) => ({ value, label }))}
          />
          <Select
            label="Service"
            value={filters.category}
            onChange={(e) => update({ category: e.target.value })}
            options={[
              { value: '', label: 'All services' },
              ...(catalogue.data?.categories || []).map((c) => ({ value: c.slug, label: c.name })),
            ]}
          />
          <Input
            label="Search"
            leftIcon={Search}
            placeholder="Phone, meter or reference"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onClear={
              search
                ? () => {
                    setSearch('');
                    update({ search: '' });
                  }
                : undefined
            }
          />
        </form>
        <DataTable
          caption="Your purchases"
          columns={columns}
          rows={q.data?.items || []}
          rowKey="reference"
          loading={q.isPending}
          onRowClick={(t) => navigate(`/app/transactions/${t.reference}`)}
          empty={{
            title: 'No transactions yet',
            description: 'Your airtime, data, electricity and TV purchases will appear here.',
          }}
        />
        {q.data && q.data.total > PAGE_SIZE && (
          <nav
            aria-label="Pagination"
            className="mt-4 flex items-center justify-between gap-3 text-sm"
          >
            <Button
              variant="secondary"
              size="sm"
              disabled={filters.page <= 1}
              onClick={() => update({ page: filters.page - 1 })}
            >
              Previous
            </Button>
            <span className="text-muted">
              Page {filters.page} of {totalPages}
            </span>
            <Button
              variant="secondary"
              size="sm"
              disabled={filters.page >= totalPages}
              onClick={() => update({ page: filters.page + 1 })}
            >
              Next
            </Button>
          </nav>
        )}
      </Card>
    </div>
  );
}

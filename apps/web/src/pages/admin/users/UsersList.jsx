import { useState } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Download, Search } from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import {
  Card,
  Button,
  Input,
  Select,
  Badge,
  DataTable,
  Callout,
  useToast,
} from '../../../components/ui/index.js';
import {
  AdminPage,
  Pagination,
  UserStatusBadge,
  useDebounced,
} from '../../../components/admin/kit.jsx';
import { useCan, NoPermission } from '../../../components/admin/AdminGate.jsx';
import { api, apiDownload } from '../../../lib/api.js';
import { formatLagos } from '../../../lib/wallet.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';
import { UsersTabs } from './UsersTabs.jsx';

const STATUS = [
  { value: '', label: 'Any status' },
  { value: 'active', label: 'Active' },
  { value: 'suspended', label: 'Suspended' },
  { value: 'banned', label: 'Banned' },
  { value: 'deleted', label: 'Deleted' },
];
const KYC = [
  { value: '', label: 'Any KYC tier' },
  { value: '1', label: 'Tier 1' },
  { value: '2', label: 'Tier 2' },
  { value: '3', label: 'Tier 3' },
];
const ROLE = [
  { value: '', label: 'Everyone' },
  { value: 'customer', label: 'Customers' },
  { value: 'staff', label: 'Staff' },
];
const SOURCE = [
  { value: '', label: 'All sign-ups' },
  { value: 'imported', label: 'From the old app' },
  { value: 'unconfirmed', label: 'Old app, not confirmed yet' },
];
const SORT = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'balance', label: 'Highest balance' },
  { value: 'lastLogin', label: 'Last sign-in' },
  { value: 'name', label: 'Name A–Z' },
];

export const initials = (name) =>
  name
    .split(' ')
    .slice(0, 2)
    .map((w) => w[0] || '')
    .join('')
    .toUpperCase();

export default function UsersList() {
  useDocumentMeta('Users | Admin');
  const can = useCan();
  const toast = useToast();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') || '');
  const search = useDebounced(q.trim(), 300);
  const [exporting, setExporting] = useState(false);
  const filters = {
    q: search.length >= 2 ? search : '',
    status: params.get('status') || '',
    kycTier: params.get('kycTier') || '',
    role: params.get('role') || '',
    source: params.get('source') || '',
    sort: params.get('sort') || 'newest',
  };
  const page = Number(params.get('page') || 1);
  const qs = new URLSearchParams(
    Object.entries({ ...filters, page, pageSize: 25 }).filter(([, v]) => v !== ''),
  ).toString();
  const list = useQuery({
    queryKey: ['admin', 'users', qs],
    queryFn: () => api(`/admin/users?${qs}`),
    placeholderData: (p) => p,
    enabled: can('users.read'),
  });

  if (!can('users.read')) return <NoPermission />;

  const set = (k, v) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    next.delete('page');
    setParams(next, { replace: true });
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const exportQs = new URLSearchParams(
        Object.entries(filters).filter(([, v]) => v !== ''),
      ).toString();
      await apiDownload(`/admin/users/export.csv?${exportQs}`, 'users.csv');
      toast.success('Export downloaded.');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setExporting(false);
    }
  };

  const columns = [
    {
      key: 'name',
      header: 'User',
      primary: true,
      render: (u) => (
        <Link
          to={`/admin/users/${u.id}`}
          onClick={(e) => e.stopPropagation()}
          className="flex min-w-0 items-center gap-3 hover:text-primary"
        >
          <span
            aria-hidden
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface-3 text-xs font-semibold"
          >
            {initials(u.name)}
          </span>
          <span className="min-w-0">
            <span className="block truncate font-medium">{u.name}</span>
            <span className="block truncate text-sm text-muted">
              <span className="font-mono">{u.customerId}</span> · {u.email}
            </span>
          </span>
        </Link>
      ),
    },
    { key: 'phone', header: 'Phone', hideOnMobile: true, render: (u) => <span>{u.phone}</span> },
    {
      key: 'status',
      header: 'Status',
      render: (u) => (
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <UserStatusBadge status={u.status} />
          {u.isStaff && <Badge tone="info">Staff</Badge>}
          {u.imported && <Badge tone="warning">Not confirmed</Badge>}
        </span>
      ),
    },
    {
      key: 'kyc',
      header: 'KYC',
      render: (u) => <span className="whitespace-nowrap">Tier {u.kycTier}</span>,
    },
    {
      key: 'balance',
      header: 'Balance',
      align: 'right',
      render: (u) => <span className="tabular-nums">{formatNaira(u.balance)}</span>,
    },
    {
      key: 'orders',
      header: 'Orders',
      align: 'right',
      hideOnMobile: true,
      render: (u) => <span className="tabular-nums">{u.orders.toLocaleString()}</span>,
    },
    {
      key: 'joined',
      header: 'Joined',
      hideOnMobile: true,
      render: (u) => (
        <span className="whitespace-nowrap text-sm text-muted">
          {formatLagos(u.createdAt).split(',')[0]}
        </span>
      ),
    },
  ];

  return (
    <AdminPage
      title="Users"
      description="Customers and staff accounts. Open a user to manage their account."
      actions={
        <Button variant="secondary" onClick={exportCsv} loading={exporting}>
          <Download className="h-4 w-4" aria-hidden /> Export CSV
        </Button>
      }
    >
      <UsersTabs />
      <Card padded={false} className="space-y-4 p-4">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_repeat(5,minmax(0,1fr))]">
          <Input
            label="Search"
            placeholder="Name, email, phone, customer ID or referral code"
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
            value={filters.status}
            onChange={(e) => set('status', e.target.value)}
          />
          <Select
            label="KYC tier"
            options={KYC}
            value={filters.kycTier}
            onChange={(e) => set('kycTier', e.target.value)}
          />
          <Select
            label="Account type"
            options={ROLE}
            value={filters.role}
            onChange={(e) => set('role', e.target.value)}
          />
          <Select
            label="Source"
            options={SOURCE}
            value={filters.source}
            onChange={(e) => set('source', e.target.value)}
          />
          <Select
            label="Sort"
            options={SORT}
            value={filters.sort}
            onChange={(e) => set('sort', e.target.value === 'newest' ? '' : e.target.value)}
          />
        </div>
        {list.isError && <Callout tone="danger">{list.error.message}</Callout>}
        <DataTable
          caption="Users"
          wide
          columns={columns}
          rows={list.data?.items || []}
          loading={list.isPending}
          onRowClick={(u) => navigate(`/admin/users/${u.id}`)}
          empty={{ title: 'No users found', description: 'Try a different search or filter.' }}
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

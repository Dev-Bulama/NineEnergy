import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Droplet, Flame, Users, GraduationCap } from 'lucide-react';
import {
  Badge,
  Button,
  Callout,
  Card,
  DataTable,
  StatCard,
  useToast,
} from '../../components/ui/index.js';
import { AdminPage, Pagination, Tabs } from '../../components/admin/kit.jsx';
import { useCan, NoPermission } from '../../components/admin/AdminGate.jsx';
import { api, apiDownload } from '../../lib/api.js';
import { formatLagos } from '../../lib/wallet.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';

const PRODUCT = { gas: 'Cooking gas', oil: 'Fuel & oil', neco: 'NECO PIN' };
const PLATFORM = { web: 'Web', ios: 'iOS', android: 'Android' };

/** Admin › Gas & oil: coming-soon mode. Who asked to hear about the launch. */
export default function GasOil() {
  useDocumentMeta('Gas & oil | Admin');
  const can = useCan();
  const toast = useToast();
  const [product, setProduct] = useState('');
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const qs = new URLSearchParams({ page: String(page), ...(product ? { product } : {}) });
  const q = useQuery({
    queryKey: ['admin', 'waitlist', product, page],
    queryFn: () => api(`/admin/gas-oil/waitlist?${qs}`),
    enabled: can('orders.manage'),
  });
  if (!can('orders.manage')) return <NoPermission />;
  const d = q.data;

  const exportCsv = async () => {
    setExporting(true);
    try {
      await apiDownload(
        `/admin/gas-oil/waitlist.csv${product ? `?product=${product}` : ''}`,
        'gas-oil-waitlist.csv',
      );
      toast.success('Export downloaded.');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setExporting(false);
    }
  };

  const columns = [
    {
      key: 'contact',
      header: 'Contact',
      primary: true,
      render: (w) => (
        <span className="block min-w-0">
          <span className="block truncate font-medium">{w.name || w.email}</span>
          {w.name && <span className="block truncate text-sm text-muted">{w.email}</span>}
        </span>
      ),
    },
    { key: 'phone', header: 'Phone', render: (w) => w.phone || '—' },
    {
      key: 'product',
      header: 'Wants',
      render: (w) => <Badge tone="info">{PRODUCT[w.product]}</Badge>,
    },
    {
      key: 'who',
      header: 'Account',
      render: (w) => (w.customer ? 'Customer' : 'Visitor'),
    },
    { key: 'platform', header: 'From', render: (w) => PLATFORM[w.platform] },
    { key: 'joinedAt', header: 'Joined', render: (w) => formatLagos(w.joinedAt) },
  ];

  return (
    <AdminPage
      title="Gas & oil"
      description="Gas and fuel delivery is in coming-soon mode. Customers can ask to be told when it launches."
      actions={
        <Button variant="secondary" leftIcon={Download} loading={exporting} onClick={exportCsv}>
          Export CSV
        </Button>
      }
    >
      <Callout title="Coming soon mode">
        Customers see gas and oil marked “Coming soon” on the website, the dashboard and the app,
        with a “Notify me” button. NECO PINs are listed the same way until a provider sells them
        (VTpass doesn’t). Ordering, delivery slots, zones, riders and vendors come in a later
        release, when you’re ready to launch.
      </Callout>
      {q.isError && <Callout tone="danger">We couldn’t load the waitlist.</Callout>}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={Users}
          label="On the waitlist"
          value={d ? (d.counts.gas + d.counts.oil + d.counts.neco).toLocaleString() : '…'}
        />
        <StatCard
          icon={Flame}
          label="Cooking gas"
          value={d ? d.counts.gas.toLocaleString() : '…'}
        />
        <StatCard
          icon={Droplet}
          label="Fuel & oil"
          value={d ? d.counts.oil.toLocaleString() : '…'}
        />
        <StatCard
          icon={GraduationCap}
          label="NECO PIN"
          value={d ? d.counts.neco.toLocaleString() : '…'}
        />
      </div>
      <Card padded={false} className="space-y-4 p-4 md:p-5">
        <Tabs
          label="Product"
          value={product}
          onChange={(v) => {
            setProduct(v);
            setPage(1);
          }}
          tabs={[
            { value: '', label: 'All' },
            { value: 'gas', label: 'Cooking gas' },
            { value: 'oil', label: 'Fuel & oil' },
            { value: 'neco', label: 'NECO PIN' },
          ]}
        />
        <DataTable
          caption="Waitlist"
          wide
          columns={columns}
          rows={d?.items || []}
          loading={q.isPending}
          empty={{
            title: 'No one yet',
            description: 'Sign-ups from the website, dashboard and app appear here.',
          }}
        />
        {d && d.total > d.pageSize && (
          <Pagination page={page} pageSize={d.pageSize} total={d.total} onPage={setPage} />
        )}
      </Card>
    </AdminPage>
  );
}

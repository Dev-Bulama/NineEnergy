import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, KeyRound, MessageCircle, RefreshCw, Search } from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import {
  Badge,
  Button,
  Callout,
  Card,
  DataTable,
  Input,
  Modal,
  Select,
  StatusBadge,
  useToast,
} from '../../../components/ui/index.js';
import { AdminPage, Pagination, useDebounced } from '../../../components/admin/kit.jsx';
import { useCan, NoPermission } from '../../../components/admin/AdminGate.jsx';
import { api, API_BASE } from '../../../lib/api.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { formatLagos } from '../../../lib/wallet.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';

const endpoint = () => new URL(`${API_BASE}/integrations/chat-orders`, window.location.origin).href;

const EXAMPLE = `{
  "reference": "ZT-10234",
  "status": "successful",
  "amount": 1500,
  "service": "airtime",
  "product": "MTN Airtime",
  "beneficiary": "08031234567",
  "paidAt": "2027-01-07T10:15:00Z",
  "customer": { "name": "Ada Obi", "phone": "08031234567", "email": "ada@example.com" }
}`;

/**
 * Admin › Chat orders: purchases made inside the chat widget, as reported by its provider.
 * Matched to customer accounts by phone number, then email.
 */
export default function ChatOrders() {
  useDocumentMeta('Chat orders | Admin');
  const can = useCan();
  const qc = useQueryClient();
  const toast = useToast();
  const [params] = useSearchParams();
  const user = params.get('user') || '';
  const [q, setQ] = useState('');
  const search = useDebounced(q.trim());
  const [status, setStatus] = useState('');
  const [matched, setMatched] = useState('');
  const [days, setDays] = useState('');
  const [page, setPage] = useState(1);
  const qs = new URLSearchParams(
    Object.entries({ q: search, status, matched, days, user, page }).filter(([, v]) => v),
  ).toString();
  const list = useQuery({
    queryKey: ['admin', 'chat-orders', qs],
    queryFn: () => api(`/admin/chat-orders?${qs}`),
    placeholderData: (p) => p,
    enabled: can('transactions.read'),
  });
  const rematch = useSubmit(async () => {
    const out = await api('/admin/chat-orders/rematch', { method: 'POST' });
    qc.invalidateQueries({ queryKey: ['admin', 'chat-orders'] });
    toast.success(
      out.matched
        ? `Linked ${out.matched} order${out.matched === 1 ? '' : 's'} to customers`
        : 'No new matches',
    );
  });
  if (!can('transactions.read')) return <NoPermission />;
  const d = list.data;
  const reset = (fn) => (e) => {
    setPage(1);
    fn(e.target.value);
  };

  const columns = [
    {
      key: 'order',
      header: 'Order',
      primary: true,
      render: (o) => (
        <span className="block min-w-0">
          <span className="block truncate font-medium">{o.product || o.service}</span>
          <span className="block font-mono text-xs text-muted">
            {o.reference}
            {o.beneficiary && ` · ${o.beneficiary}`}
          </span>
        </span>
      ),
    },
    {
      key: 'customer',
      header: 'Customer',
      render: (o) =>
        o.customer ? (
          <span className="block min-w-0 text-sm">
            {can('users.read') ? (
              <Link
                to={`/admin/users/${o.customer.id}`}
                className="block truncate hover:text-primary"
              >
                {o.customer.name}
              </Link>
            ) : (
              <span className="block truncate">{o.customer.name}</span>
            )}
            <span className="block font-mono text-xs text-muted">{o.customer.customerId}</span>
          </span>
        ) : (
          <span className="block min-w-0 text-sm">
            <span className="block truncate">
              {o.contact.name || o.contact.phone || o.contact.email || '—'}
            </span>
            <Badge tone="neutral">No account</Badge>
          </span>
        ),
    },
    { key: 'amount', header: 'Amount', render: (o) => formatNaira(o.amount) },
    { key: 'status', header: 'Status', render: (o) => <StatusBadge status={o.status} /> },
    {
      key: 'date',
      header: 'Date',
      hideOnMobile: true,
      render: (o) => <span className="text-sm">{formatLagos(o.paidAt || o.createdAt)}</span>,
    },
  ];

  return (
    <AdminPage
      title="Chat orders"
      description="Purchases made inside the chat widget on the website, sent to us by the widget’s provider."
      actions={
        <Button
          variant="secondary"
          leftIcon={RefreshCw}
          loading={rematch.pending}
          onClick={() => rematch.run()}
        >
          Match to customers
        </Button>
      }
    >
      {can('integrations.manage') && <KeyCard />}
      {d && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Card>
            <p className="text-sm text-muted">Orders</p>
            <p className="font-heading text-2xl font-bold">{d.total.toLocaleString('en-NG')}</p>
          </Card>
          <Card>
            <p className="text-sm text-muted">Successful value</p>
            <p className="font-heading text-2xl font-bold">
              {formatNaira(d.summary.successfulAmount)}
            </p>
          </Card>
          <Card>
            <p className="text-sm text-muted">Customers with accounts</p>
            <p className="font-heading text-2xl font-bold">{d.summary.customers}</p>
          </Card>
        </div>
      )}
      <Card padded={false} className="p-4">
        {user && (
          <Callout tone="info" className="mb-4">
            Showing one customer’s orders.{' '}
            <Link to="/admin/chat-orders" className="font-semibold underline">
              Show all
            </Link>
          </Callout>
        )}
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <Input
            className="w-full sm:w-auto sm:min-w-[14rem] sm:flex-1"
            label="Search"
            placeholder="Reference, name, phone, email or Customer ID"
            leftIcon={Search}
            value={q}
            onChange={reset(setQ)}
            onClear={q ? () => setQ('') : undefined}
          />
          <Select
            className="min-w-[8rem] flex-1 sm:w-40 sm:flex-none"
            label="Status"
            options={[
              { value: '', label: 'Any' },
              { value: 'successful', label: 'Successful' },
              { value: 'pending', label: 'Pending' },
              { value: 'failed', label: 'Failed' },
              { value: 'refunded', label: 'Refunded' },
            ]}
            value={status}
            onChange={reset(setStatus)}
          />
          <Select
            className="min-w-[8rem] flex-1 sm:w-44 sm:flex-none"
            label="Account"
            options={[
              { value: '', label: 'Any' },
              { value: 'yes', label: 'Has an account' },
              { value: 'no', label: 'No account yet' },
            ]}
            value={matched}
            onChange={reset(setMatched)}
          />
          <Select
            className="min-w-[8rem] flex-1 sm:w-40 sm:flex-none"
            label="Period"
            options={[
              { value: '', label: 'All time' },
              { value: '7', label: 'Last 7 days' },
              { value: '30', label: 'Last 30 days' },
              { value: '90', label: 'Last 90 days' },
            ]}
            value={days}
            onChange={reset(setDays)}
          />
        </div>
        {list.isError ? (
          <Callout tone="danger">{list.error.message}</Callout>
        ) : (
          <>
            <DataTable
              caption="Chat orders"
              rowKey="id"
              loading={list.isLoading}
              rows={d?.items || []}
              columns={columns}
              empty={{
                icon: MessageCircle,
                title: 'No chat orders yet',
                description: 'They appear here once the chat provider starts sending them.',
              }}
            />
            {d && <Pagination page={page} pageSize={d.pageSize} total={d.total} onPage={setPage} />}
          </>
        )}
      </Card>
    </AdminPage>
  );
}

/** Super Admin: the key and instructions to give the chat provider. */
function KeyCard() {
  const qc = useQueryClient();
  const toast = useToast();
  const [shown, setShown] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const status = useQuery({
    queryKey: ['admin', 'chat-orders', 'key'],
    queryFn: () => api('/admin/chat-orders/key'),
  });
  const issue = useSubmit(async () => {
    const out = await api('/admin/chat-orders/key', { method: 'POST' });
    setShown(out.key);
    setConfirm(false);
    qc.setQueryData(['admin', 'chat-orders', 'key'], {
      configured: true,
      hint: out.hint,
      createdAt: out.createdAt,
    });
  });
  const revoke = useSubmit(async () => {
    qc.setQueryData(
      ['admin', 'chat-orders', 'key'],
      await api('/admin/chat-orders/key', { method: 'DELETE' }),
    );
    toast.success('Key turned off');
  });
  const copy = async (text, what) => {
    await navigator.clipboard?.writeText(text);
    toast.success(`${what} copied`);
  };
  const k = status.data;
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-heading text-lg font-semibold">
            <KeyRound className="h-5 w-5 text-primary" aria-hidden /> Connect your chat provider
          </h2>
          <p className="mt-1 max-w-2xl text-[15px] text-muted">
            The chat widget runs on its provider’s servers, so we only see purchases they send us.
            Give them the address and key below and ask them to send each order (and any status
            change) as JSON. Amounts are in naira.
          </p>
        </div>
        {k?.configured ? (
          <Badge tone="success">Key ending {k.hint}</Badge>
        ) : (
          <Badge tone="neutral">Not connected</Badge>
        )}
      </div>
      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-[10rem_minmax(0,1fr)]">
        <dt className="font-medium">Address (POST)</dt>
        <dd className="flex min-w-0 items-center gap-2">
          <code className="min-w-0 truncate rounded bg-surface-2 px-2 py-1">{endpoint()}</code>
          <Button
            size="sm"
            variant="ghost"
            leftIcon={Copy}
            onClick={() => copy(endpoint(), 'Address')}
          >
            Copy
          </Button>
        </dd>
        <dt className="font-medium">Header</dt>
        <dd>
          <code className="rounded bg-surface-2 px-2 py-1">X-Api-Key: &lt;your key&gt;</code>
        </dd>
        <dt className="font-medium">Example body</dt>
        <dd className="min-w-0">
          <pre className="overflow-x-auto rounded bg-surface-2 p-3 text-xs">{EXAMPLE}</pre>
        </dd>
      </dl>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          loading={issue.pending}
          onClick={() => (k?.configured ? setConfirm(true) : issue.run())}
        >
          {k?.configured ? 'Replace key' : 'Create key'}
        </Button>
        {k?.configured && (
          <Button variant="secondary" loading={revoke.pending} onClick={() => revoke.run()}>
            Turn off
          </Button>
        )}
      </div>
      {(issue.error || revoke.error) && (
        <Callout tone="danger" className="mt-3">
          {(issue.error || revoke.error).message}
        </Callout>
      )}
      <Modal
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Replace the key?"
        description="The current key stops working straight away. Give the new one to your chat provider."
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
            <Button loading={issue.pending} onClick={() => issue.run()}>
              Replace key
            </Button>
          </>
        }
      />
      <Modal
        open={Boolean(shown)}
        onClose={() => setShown(null)}
        title="Your new key"
        description="Copy it now and send it to your chat provider securely. You won’t see it again."
        footer={<Button onClick={() => setShown(null)}>Done</Button>}
      >
        <div className="flex items-center gap-2">
          <code
            data-testid="chat-orders-key"
            className="min-w-0 flex-1 break-all rounded bg-surface-2 p-3 text-sm"
          >
            {shown}
          </code>
          <Button variant="secondary" leftIcon={Copy} onClick={() => copy(shown, 'Key')}>
            Copy
          </Button>
        </div>
      </Modal>
    </Card>
  );
}

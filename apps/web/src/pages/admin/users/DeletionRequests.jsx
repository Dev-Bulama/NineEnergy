import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { formatNaira } from '@nine/shared/money';
import {
  Card,
  Button,
  StatusBadge,
  Callout,
  DataTable,
  useToast,
} from '../../../components/ui/index.js';
import { AdminPage, ActionModal, Tabs } from '../../../components/admin/kit.jsx';
import { useCan, NoPermission } from '../../../components/admin/AdminGate.jsx';
import { api } from '../../../lib/api.js';
import { formatLagos } from '../../../lib/wallet.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';
import { UsersTabs, deletionsKey } from './UsersTabs.jsx';

export default function DeletionRequests() {
  useDocumentMeta('Deletion requests | Admin');
  const can = useCan();
  const qc = useQueryClient();
  const toast = useToast();
  const [status, setStatus] = useState('pending');
  const [action, setAction] = useState(null);
  const q = useQuery({
    queryKey: [...deletionsKey, status],
    queryFn: () => api(`/admin/deletion-requests?status=${status}`),
    enabled: can('users.write'),
  });
  if (!can('users.write')) return <NoPermission />;

  const complete = (d) =>
    setAction({
      title: `Delete ${d.user.name}’s account?`,
      body: 'This can’t be undone. Their name, email, phone, address, avatar, saved beneficiaries, devices and notifications are removed and they’re signed out. Transactions, ledger entries and KYC records are kept for the legal retention period, under an anonymous account.',
      cta: 'Delete account',
      tone: 'danger',
      run: () => api(`/admin/deletion-requests/${d.id}/complete`, { method: 'POST' }),
      done: 'Account deleted.',
    });
  const reject = (d) =>
    setAction({
      title: 'Decline this request?',
      body: 'For example when there’s an open dispute or a balance to settle. The customer sees your reason.',
      cta: 'Decline request',
      reason: 'required',
      reasonLabel: 'Reason shown to the customer',
      run: (reason) =>
        api(`/admin/deletion-requests/${d.id}/reject`, { method: 'POST', body: { reason } }),
      done: 'Request declined.',
    });

  const columns = [
    {
      key: 'user',
      header: 'Customer',
      primary: true,
      render: (d) =>
        d.user.status === 'deleted' ? (
          <span className="font-medium text-muted">Deleted account</span>
        ) : (
          <Link to={`/admin/users/${d.user.id}`} className="block min-w-0 hover:text-primary">
            <span className="block truncate font-medium">{d.user.name}</span>
            <span className="block truncate text-sm text-muted">{d.user.email}</span>
          </Link>
        ),
    },
    {
      key: 'reason',
      header: 'Reason',
      hideOnMobile: true,
      render: (d) => <span className="line-clamp-2 text-sm">{d.reason || '—'}</span>,
    },
    {
      key: 'balance',
      header: 'Wallet now',
      align: 'right',
      render: (d) => (
        <span className={d.walletBalance ? 'font-semibold text-warning' : 'tabular-nums'}>
          {formatNaira(d.walletBalance)}
        </span>
      ),
    },
    {
      key: 'date',
      header: 'Requested',
      render: (d) => <span className="text-sm">{formatLagos(d.createdAt)}</span>,
    },
    status === 'pending'
      ? {
          key: 'actions',
          header: 'Actions',
          render: (d) => (
            <span className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="danger"
                disabled={d.walletBalance !== 0}
                title={d.walletBalance ? 'Settle the wallet balance first' : undefined}
                onClick={() => complete(d)}
              >
                Delete
              </Button>
              <Button size="sm" variant="secondary" onClick={() => reject(d)}>
                Decline
              </Button>
            </span>
          ),
        }
      : {
          key: 'status',
          header: 'Outcome',
          render: (d) => (
            <span className="text-sm">
              <StatusBadge status={d.status} />
              {d.handledBy && <span className="mt-1 block text-muted">by {d.handledBy}</span>}
            </span>
          ),
        },
  ];

  const blocked = (q.data?.items || []).some((d) => d.status === 'pending' && d.walletBalance);
  return (
    <AdminPage
      title="Users"
      description="Customers who asked us to delete their account. Respond within 30 days."
    >
      <UsersTabs />
      <Tabs
        label="Request status"
        value={status}
        onChange={setStatus}
        tabs={[
          { value: 'pending', label: 'Waiting' },
          { value: 'completed', label: 'Deleted' },
          { value: 'rejected', label: 'Declined' },
          { value: 'cancelled', label: 'Cancelled' },
        ]}
      />
      {q.isError && <Callout tone="danger">{q.error.message}</Callout>}
      {blocked && (
        <Callout tone="info" title="Settle balances first">
          Accounts with money in the wallet can’t be deleted. Refund the customer or make a wallet
          adjustment to zero, then delete.
        </Callout>
      )}
      <Card padded={false} className="p-4">
        <DataTable
          caption="Deletion requests"
          wide
          columns={columns}
          rows={q.data?.items || []}
          loading={q.isPending}
          empty={{
            title: status === 'pending' ? 'No requests waiting' : 'Nothing here',
            description: 'Requests from Settings › Profile › Delete account appear here.',
          }}
        />
      </Card>
      <ActionModal
        action={action}
        onClose={() => setAction(null)}
        onDone={(_, a) => {
          toast.success(a.done);
          qc.invalidateQueries({ queryKey: deletionsKey });
          qc.invalidateQueries({ queryKey: ['admin', 'users'] });
        }}
      />
    </AdminPage>
  );
}

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Card,
  Badge,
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
import { UsersTabs, tierRequestsKey } from './UsersTabs.jsx';

const VOLUME = {
  under_500k: 'Under ₦500k',
  '500k_2m': '₦500k – ₦2m',
  '2m_10m': '₦2m – ₦10m',
  over_10m: 'Over ₦10m',
};
const TIER = { agent: 'Agent', reseller: 'Reseller', customer: 'Customer' };

/** Admin › Users › Upgrade requests: customers asking for agent or reseller pricing. */
export default function TierRequests() {
  useDocumentMeta('Upgrade requests | Admin');
  const can = useCan();
  const qc = useQueryClient();
  const toast = useToast();
  const [status, setStatus] = useState('pending');
  const [action, setAction] = useState(null);
  const q = useQuery({
    queryKey: [...tierRequestsKey, status],
    queryFn: () => api(`/admin/tier-requests?status=${status}`),
    enabled: can('users.read'),
  });
  if (!can('users.read')) return <NoPermission />;

  const approve = (r) =>
    setAction({
      title: `Make ${r.user.name} ${r.tier === 'agent' ? 'an agent' : 'a reseller'}?`,
      body: `${r.businessName} gets ${TIER[r.tier].toLowerCase()} prices straight away and can create API keys for the reseller API.`,
      cta: 'Approve',
      run: () => api(`/admin/tier-requests/${r.id}/approve`, { method: 'POST', body: {} }),
      done: 'Approved. The customer has been told.',
    });
  const reject = (r) =>
    setAction({
      title: 'Decline this request?',
      body: 'The customer sees your reason and can ask again.',
      cta: 'Decline',
      reason: 'required',
      reasonLabel: 'Reason shown to the customer',
      run: (note) => api(`/admin/tier-requests/${r.id}/reject`, { method: 'POST', body: { note } }),
      done: 'Request declined.',
    });

  const columns = [
    {
      key: 'user',
      header: 'Customer',
      primary: true,
      render: (r) => (
        <Link to={`/admin/users/${r.user.id}`} className="block min-w-0 hover:text-primary">
          <span className="block truncate font-medium">{r.user.name}</span>
          <span className="block truncate text-sm text-muted">{r.user.email}</span>
        </Link>
      ),
    },
    {
      key: 'business',
      header: 'Business',
      render: (r) => (
        <span className="block min-w-0">
          <span className="block font-medium">{r.businessName}</span>
          {r.useCase && <span className="line-clamp-2 text-sm text-muted">{r.useCase}</span>}
        </span>
      ),
    },
    { key: 'tier', header: 'Wants', render: (r) => <Badge tone="info">{TIER[r.tier]}</Badge> },
    {
      key: 'volume',
      header: 'Monthly sales',
      hideOnMobile: true,
      render: (r) => VOLUME[r.monthlyVolume] || '—',
    },
    { key: 'kyc', header: 'KYC', render: (r) => `Tier ${r.user.kycTier}` },
    {
      key: 'date',
      header: 'Asked',
      render: (r) => <span className="text-sm">{formatLagos(r.createdAt)}</span>,
    },
    status === 'pending'
      ? {
          key: 'actions',
          header: 'Actions',
          render: (r) =>
            can('users.write') ? (
              <span className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => approve(r)}>
                  Approve
                </Button>
                <Button size="sm" variant="secondary" onClick={() => reject(r)}>
                  Decline
                </Button>
              </span>
            ) : (
              '—'
            ),
        }
      : {
          key: 'status',
          header: 'Outcome',
          render: (r) => (
            <span className="text-sm">
              <StatusBadge status={r.status} />
              {r.reviewNote && <span className="mt-1 block text-muted">{r.reviewNote}</span>}
            </span>
          ),
        },
  ];

  return (
    <AdminPage title="Users" description="Customers asking to become agents or resellers.">
      <UsersTabs />
      <Tabs
        label="Request status"
        value={status}
        onChange={setStatus}
        tabs={[
          { value: 'pending', label: 'Waiting' },
          { value: 'approved', label: 'Approved' },
          { value: 'rejected', label: 'Declined' },
          { value: 'cancelled', label: 'Cancelled' },
        ]}
      />
      {q.isError && <Callout tone="danger">{q.error.message}</Callout>}
      <Card padded={false} className="p-4">
        <DataTable
          caption="Upgrade requests"
          wide
          columns={columns}
          rows={q.data?.items || []}
          loading={q.isPending}
          empty={{
            title: status === 'pending' ? 'No requests waiting' : 'Nothing here',
            description: 'Requests from Settings › Developers appear here.',
          }}
        />
      </Card>
      <ActionModal
        action={action}
        onClose={() => setAction(null)}
        onDone={(_, a) => {
          toast.success(a.done);
          qc.invalidateQueries({ queryKey: tierRequestsKey });
          qc.invalidateQueries({ queryKey: ['admin', 'users'] });
        }}
      />
    </AdminPage>
  );
}

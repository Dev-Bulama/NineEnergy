import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Badge,
  Button,
  Callout,
  DataTable,
  StatusBadge,
  Skeleton,
  useToast,
} from '../../../components/ui/index.js';
import { ActionModal } from '../../../components/admin/kit.jsx';
import { useCan } from '../../../components/admin/AdminGate.jsx';
import { api } from '../../../lib/api.js';
import { formatLagos } from '../../../lib/wallet.js';

/** User detail › API: a reseller's keys (revocable by staff) and webhook health. */
export default function UserDeveloper({ id }) {
  const can = useCan();
  const qc = useQueryClient();
  const toast = useToast();
  const [action, setAction] = useState(null);
  const key = ['admin', 'users', id, 'developer'];
  const q = useQuery({ queryKey: key, queryFn: () => api(`/admin/users/${id}/developer`) });
  if (q.isPending) return <Skeleton className="h-40" />;
  if (q.isError) return <Callout tone="danger">{q.error.message}</Callout>;
  const { keys, webhook, deliveries } = q.data;

  const revoke = (k) =>
    setAction({
      title: `Revoke “${k.name}”?`,
      body: 'Anything using this key stops working straight away. The customer can create a new one.',
      cta: 'Revoke key',
      tone: 'danger',
      reason: 'required',
      reasonLabel: 'Reason (kept in the audit log)',
      run: (reason) =>
        api(`/admin/users/${id}/api-keys/${k.id}/revoke`, { method: 'POST', body: { reason } }),
      done: 'Key revoked.',
    });

  const columns = [
    {
      key: 'name',
      header: 'Key',
      primary: true,
      render: (k) => (
        <span className="block min-w-0">
          <span className="block font-medium">{k.name}</span>
          <span className="block break-all font-mono text-sm text-muted">
            {k.prefix}…{k.last4}
          </span>
        </span>
      ),
    },
    {
      key: 'scopes',
      header: 'Can',
      render: (k) => (
        <span className="flex flex-wrap gap-1">
          {k.scopes.map((s) => (
            <Badge key={s} tone="info">
              {s === 'purchase' ? 'Buy' : 'Read'}
            </Badge>
          ))}
        </span>
      ),
    },
    {
      key: 'ips',
      header: 'IP allow-list',
      render: (k) => <span className="text-sm">{k.ipAllowlist.join(', ') || 'Any'}</span>,
    },
    {
      key: 'used',
      header: 'Last used',
      render: (k) =>
        k.lastUsedAt ? (
          <span className="text-sm">
            {formatLagos(k.lastUsedAt)}
            <span className="block font-mono text-muted">{k.lastUsedIp}</span>
          </span>
        ) : (
          'Never'
        ),
    },
    {
      key: 'actions',
      header: 'Status',
      render: (k) =>
        k.revokedAt ? (
          <Badge tone="neutral">Revoked</Badge>
        ) : can('users.write') ? (
          <Button size="sm" variant="secondary" onClick={() => revoke(k)}>
            Revoke
          </Button>
        ) : (
          <Badge tone="success">Active</Badge>
        ),
    },
  ];

  return (
    <div className="space-y-5">
      <DataTable
        caption="API keys"
        wide
        columns={columns}
        rows={keys}
        empty={{ title: 'No API keys', description: 'Keys the customer creates appear here.' }}
      />
      <div className="space-y-2 border-t border-line pt-4">
        <h3 className="font-heading font-semibold">Webhook</h3>
        {webhook ? (
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <span className="break-all font-mono">{webhook.url}</span>
            <Badge tone={webhook.isActive ? 'success' : 'danger'}>
              {webhook.isActive ? 'On' : webhook.disabledAt ? 'Switched off (failing)' : 'Off'}
            </Badge>
          </p>
        ) : (
          <p className="text-sm text-muted">No webhook set up.</p>
        )}
        {deliveries.length > 0 && (
          <ul className="divide-y divide-line text-sm">
            {deliveries.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
                <span className="min-w-0 flex-1">
                  {d.event} {d.reference && <span className="text-muted">· {d.reference}</span>}
                </span>
                <span className="text-muted">{formatLagos(d.createdAt)}</span>
                <StatusBadge status={d.status} />
              </li>
            ))}
          </ul>
        )}
      </div>
      <ActionModal
        action={action}
        onClose={() => setAction(null)}
        onDone={(_, a) => {
          toast.success(a.done);
          qc.invalidateQueries({ queryKey: key });
        }}
      />
    </div>
  );
}

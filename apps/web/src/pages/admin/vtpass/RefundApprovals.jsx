import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { formatNaira } from '@nine/shared/money';
import {
  Card,
  Button,
  Input,
  Callout,
  StatusBadge,
  DataTable,
  Modal,
  Select,
  useToast,
} from '../../../components/ui/index.js';
import { api } from '../../../lib/api.js';
import { formatLagos } from '../../../lib/wallet.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { AdminError } from './VtpassLayout.jsx';

export const refundQueueKey = ['admin', 'refund-requests'];

/** Pending-approval count for the tab badge. */
export function usePendingRefunds({ enabled = true } = {}) {
  return useQuery({
    enabled,
    queryKey: [...refundQueueKey, 'pending', 1],
    queryFn: () => api('/admin/vtpass/refund-requests?status=pending'),
    retry: false,
  });
}

/**
 * Checker queue for reconciliation refunds. Staff with refunds.approve approve or
 * reject; the server refuses anyone deciding their own request (MAKER_CHECKER).
 */
export default function RefundApprovals() {
  const qc = useQueryClient();
  const toast = useToast();
  const [status, setStatus] = useState('pending');
  const [decision, setDecision] = useState(null); // { approve, row }
  const [note, setNote] = useState('');
  const me = useQuery({ queryKey: ['admin-me'], queryFn: () => api('/admin/me'), retry: false });
  const canApprove = me.data?.user.permissions.includes('refunds.approve');
  const q = useQuery({
    queryKey: [...refundQueueKey, status, 1],
    queryFn: () => api(`/admin/vtpass/refund-requests?status=${status}`),
    placeholderData: (p) => p,
    retry: false,
  });

  const decide = useSubmit(async () => {
    const verb = decision.approve ? 'approve' : 'reject';
    await api(`/admin/vtpass/refund-requests/${decision.row.id}/${verb}`, {
      method: 'POST',
      body: { note: note || undefined },
    });
    qc.invalidateQueries({ queryKey: refundQueueKey });
    qc.invalidateQueries({ queryKey: ['admin', 'reconciliation'] });
    toast.success(
      decision.approve ? 'Approved. Refunded to the customer’s wallet.' : 'Refund rejected.',
    );
    setDecision(null);
    setNote('');
  });

  const own = (r) => r.requested_by_email && r.requested_by_email === me.data?.user.email;
  const columns = [
    {
      key: 'order',
      header: 'Order',
      primary: true,
      render: (r) => (
        <span className="min-w-0">
          <span className="block truncate font-medium">{r.service_name || '—'}</span>
          <span className="block truncate font-mono text-xs text-muted">{r.reference}</span>
        </span>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      render: (r) => <span className="tabular-nums">{formatNaira(r.amount)}</span>,
    },
    {
      key: 'reason',
      header: 'Reason',
      render: (r) => (
        <span className="text-sm">
          {r.note}
          <span className="block text-xs text-muted">
            by {r.requested_by_email} · {formatLagos(r.created_at)}
          </span>
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <span className="text-sm">
          <StatusBadge status={r.status} />
          {r.decided_by_email && (
            <span className="mt-1 block text-xs text-muted">
              {r.decided_by_email}
              {r.decision_note ? ` · ${r.decision_note}` : ''}
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) =>
        r.status !== 'pending' ? (
          <span className="text-sm text-muted">—</span>
        ) : !canApprove ? (
          <span className="text-sm text-muted">Awaiting a finance approver</span>
        ) : own(r) ? (
          <span className="text-sm text-muted">Your request: another approver must decide</span>
        ) : (
          <span className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="danger"
              onClick={() => setDecision({ approve: true, row: r })}
            >
              Approve refund
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setDecision({ approve: false, row: r })}
            >
              Reject
            </Button>
          </span>
        ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="max-w-2xl text-[15px] text-muted">
          Refunds requested from reconciliation wait here. A different staff member with refund
          approval rights must approve before any money moves.
        </p>
        <Select
          label="Show"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="w-44"
          options={[
            { value: 'pending', label: 'Pending' },
            { value: 'approved', label: 'Approved' },
            { value: 'rejected', label: 'Rejected' },
            { value: 'all', label: 'All' },
          ]}
        />
      </div>
      {q.isError && <AdminError error={q.error} />}
      <Card padded={false} className="p-4" role="tabpanel" aria-label="Refund approvals">
        <DataTable
          caption="Refund requests"
          wide
          columns={columns}
          rows={q.data?.data || []}
          rowKey="id"
          loading={q.isPending}
          empty={{
            title: status === 'pending' ? 'Nothing to approve' : 'No requests',
            description:
              status === 'pending'
                ? 'Refund requests from reconciliation appear here.'
                : 'Try another filter.',
          }}
        />
      </Card>

      <Modal
        open={Boolean(decision)}
        onClose={() => !decide.pending && setDecision(null)}
        title={decision?.approve ? 'Approve refund' : 'Reject refund'}
        description={
          decision?.approve
            ? 'Returns the full amount to the customer’s wallet and marks the order reversed.'
            : 'No money moves. The requester can raise a new request later.'
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setDecision(null)} disabled={decide.pending}>
              Cancel
            </Button>
            <Button
              variant={decision?.approve ? 'danger' : 'primary'}
              loading={decide.pending}
              onClick={() => decide.run()}
            >
              {decision?.approve ? 'Approve refund' : 'Reject'}
            </Button>
          </>
        }
      >
        {decision && (
          <div className="space-y-4">
            {decide.error && !Object.keys(decide.fields).length && (
              <Callout tone="danger">{decide.error.message}</Callout>
            )}
            <p className="text-[15px]">
              {decision.row.service_name} · {decision.row.beneficiary} ·{' '}
              {formatNaira(decision.row.amount)}
            </p>
            <p className="text-sm text-muted">Reason given: {decision.row.note}</p>
            <Input
              label={decision.approve ? 'Note' : 'Reason (required)'}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              error={decide.fields.note}
            />
          </div>
        )}
      </Modal>
    </div>
  );
}

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Send, HandCoins, X } from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import {
  Card,
  Button,
  StatusBadge,
  Callout,
  DataTable,
  useToast,
} from '../../../components/ui/index.js';
import { ActionModal, Tabs, Pagination } from '../../../components/admin/kit.jsx';
import { useCan } from '../../../components/admin/AdminGate.jsx';
import ExportButtons from '../../../components/admin/ExportButtons.jsx';
import { api } from '../../../lib/api.js';
import { formatLagos } from '../../../lib/wallet.js';

const STATUSES = [
  { value: 'pending', label: 'Waiting' },
  { value: 'processing', label: 'Sending' },
  { value: 'paid', label: 'Paid' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'failed', label: 'Failed' },
];

/** Admin › Wallets › Withdrawals: customers taking their earnings out to a bank account. */
export default function Withdrawals() {
  const can = useCan();
  const qc = useQueryClient();
  const toast = useToast();
  const [status, setStatus] = useState('pending');
  const [page, setPage] = useState(1);
  const [action, setAction] = useState(null);
  const list = useQuery({
    queryKey: ['admin', 'withdrawals', status, page],
    queryFn: () => api(`/admin/withdrawals?status=${status}&page=${page}`),
    placeholderData: (p) => p,
  });
  const canApprove = can('withdrawals.approve');
  const bank = (w) => (
    <span className="block text-sm">
      <span className="font-medium">{w.accountName}</span>
      <span className="block text-xs text-muted">
        {w.bankName} · {w.accountNumber}
      </span>
    </span>
  );
  const columns = [
    {
      key: 'user',
      header: 'Customer',
      primary: true,
      render: (w) => (
        <Link to={`/admin/users/${w.user.id}`} className="block min-w-0 hover:text-primary">
          <span className="block truncate font-medium">{w.user.name}</span>
          <span className="block truncate text-xs text-muted">{w.user.email}</span>
        </Link>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      render: (w) => (
        <span className="tabular-nums">
          <span className="font-semibold">{formatNaira(w.amount)}</span>
          <span className="block text-xs text-muted">+ {formatNaira(w.fee)} fee</span>
        </span>
      ),
    },
    { key: 'bank', header: 'Pay to', render: bank },
    {
      key: 'date',
      header: 'Asked',
      render: (w) => <span className="text-sm text-muted">{formatLagos(w.createdAt)}</span>,
    },
    status === 'pending'
      ? {
          key: 'actions',
          header: 'Decision',
          render: (w) =>
            !canApprove ? (
              <span className="text-sm text-muted">Waiting for Finance</span>
            ) : (
              <span className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => setAction(actionFor(w, 'send'))}>
                  <Send className="h-4 w-4" aria-hidden /> Send
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setAction(actionFor(w, 'paid'))}
                >
                  <HandCoins className="h-4 w-4" aria-hidden /> Paid by hand
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => setAction(actionFor(w, 'reject'))}
                >
                  <X className="h-4 w-4" aria-hidden /> Reject
                </Button>
              </span>
            ),
        }
      : {
          key: 'status',
          header: 'Status',
          render: (w) => (
            <span className="text-sm">
              <StatusBadge status={w.status} />
              <span className="mt-1 block text-xs text-muted">
                {w.method === 'manual' ? `By hand · ${w.bankReference}` : ''}
                {w.method === 'paystack' ? 'Paystack Transfer' : ''}
                {w.note ? ` “${w.note}”` : ''}
              </span>
            </span>
          ),
        },
  ];
  return (
    <div className="space-y-4">
      <ExportButtons
        path="/admin/wallet/export/withdrawals"
        name="withdrawals"
        filters={{ status }}
      />
      <Tabs
        label="Withdrawal status"
        value={status}
        onChange={(v) => {
          setStatus(v);
          setPage(1);
        }}
        tabs={STATUSES}
      />
      <Callout tone="info">
        Customers can withdraw only what they earned (referral rewards and cashback), never money
        they paid in. The amount and fee leave their wallet when they ask; rejecting or a failed
        transfer puts it all back. The fee and minimum are in Settings › Withdrawals.
      </Callout>
      <Card padded={false} className="p-4">
        <DataTable
          caption="Withdrawals"
          wide
          columns={columns}
          rows={list.data?.items || []}
          loading={list.isPending}
          empty={{
            title: status === 'pending' ? 'Nothing waiting' : 'None yet',
            description: 'Withdrawal requests from customers appear here.',
          }}
        />
        {list.data && (
          <Pagination page={page} pageSize={25} total={list.data.total} onPage={setPage} />
        )}
      </Card>
      <ActionModal
        action={action}
        onClose={() => setAction(null)}
        onDone={(_, a) => {
          toast.success(a.done);
          qc.invalidateQueries({ queryKey: ['admin', 'withdrawals'] });
        }}
      />
    </div>
  );
}

function actionFor(w, kind) {
  if (kind === 'send')
    return {
      title: `Send ${formatNaira(w.amount)} by Paystack?`,
      body: `Paystack transfers it from your Paystack balance to ${w.accountName}, ${w.bankName} ${w.accountNumber}.`,
      cta: 'Send now',
      run: () => api(`/admin/withdrawals/${w.id}/approve`, { method: 'POST' }),
      done: 'Sent to Paystack. It shows as paid when the bank confirms.',
    };
  if (kind === 'paid')
    return {
      title: 'Mark as paid by hand?',
      body: `Use this when you sent ${formatNaira(w.amount)} to ${w.accountName} from your bank app yourself.`,
      cta: 'Mark paid',
      reason: 'required',
      reasonLabel: 'Bank reference',
      reasonHint: 'The reference or session ID on your bank’s receipt.',
      run: (ref) =>
        api(`/admin/withdrawals/${w.id}/paid`, { method: 'POST', body: { bankReference: ref } }),
      done: 'Marked as paid.',
    };
  return {
    title: 'Reject this withdrawal?',
    body: `${formatNaira(w.amount + w.fee)} goes back to ${w.user.name}’s wallet. They see your reason.`,
    cta: 'Reject',
    tone: 'danger',
    reason: 'required',
    reasonLabel: 'Reason for the customer',
    run: (note) => api(`/admin/withdrawals/${w.id}/reject`, { method: 'POST', body: { note } }),
    done: 'Rejected. The money is back in their wallet.',
  };
}

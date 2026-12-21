import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { formatNaira } from '@nine/shared/money';
import {
  Card,
  Button,
  Input,
  Callout,
  Badge,
  StatusBadge,
  DataTable,
  Modal,
  useToast,
} from '../../../components/ui/index.js';
import { api } from '../../../lib/api.js';
import { formatLagos } from '../../../lib/wallet.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';
import { cn } from '../../../lib/cn.js';
import { AdminError } from './VtpassLayout.jsx';
import RefundApprovals, { usePendingRefunds, refundQueueKey } from './RefundApprovals.jsx';

const TABS = [
  ['mismatch', 'Status mismatch', 'VTpass and our record disagree.'],
  [
    'platform_only',
    'Missing on VTpass',
    'Orders we sent that VTpass has no record of (after 30 min).',
  ],
  ['vtpass_only', 'VTpass only', 'VTpass records with no matching order here.'],
  ['matched', 'Matched', 'Both sides agree.'],
  ['refunds', 'Refund approvals', 'Refunds waiting for a second staff member to approve.'],
];
const ACTIONS = {
  refund: {
    title: 'Request a refund',
    body: 'Sends a refund of the full amount for approval. Another staff member with refund approval rights must approve it before the customer’s wallet is credited.',
    cta: 'Request refund',
  },
  resolve: {
    title: 'Mark resolved',
    body: 'Hide this row once you’ve checked it.',
    cta: 'Resolve',
  },
  attach: {
    title: 'Attach to a customer',
    body: 'Link this VTpass record to a customer for reporting. This never moves money.',
    cta: 'Attach',
  },
};

export default function Reconciliation() {
  useDocumentMeta('Reconciliation | Admin');
  const qc = useQueryClient();
  const toast = useToast();
  const [tab, setTab] = useState('mismatch');
  const [page, setPage] = useState(1);
  const [action, setAction] = useState(null); // { kind, row }
  const [note, setNote] = useState('');
  const [userId, setUserId] = useState('');
  const pendingRefunds = usePendingRefunds();
  // The refunds tab still needs the other tabs' counts, so it loads the mismatch tab.
  const listTab = tab === 'refunds' ? 'mismatch' : tab;
  const q = useQuery({
    queryKey: ['admin', 'reconciliation', listTab, page],
    queryFn: () => api(`/admin/vtpass/reconciliation?tab=${listTab}&page=${page}`),
    placeholderData: (p) => p,
    retry: false,
  });

  const target = (row) => (row.id ? { vtpassId: row.id } : { transactionId: row.transaction_id });
  const run = useSubmit(async (kind, row, extra = {}) => {
    const r = await api('/admin/vtpass/reconciliation/action', {
      method: 'POST',
      body: { kind, ...target(row), ...extra },
    });
    qc.invalidateQueries({ queryKey: ['admin', 'reconciliation'] });
    if (kind === 'refund') qc.invalidateQueries({ queryKey: refundQueueKey });
    setAction(null);
    setNote('');
    setUserId('');
    toast.success(
      kind === 'refund'
        ? 'Refund requested. It needs another staff member’s approval.'
        : kind === 'requery'
          ? 'Status refreshed from VTpass.'
          : 'Done.',
    );
    return r;
  });

  const counts = { ...(q.data?.counts || {}), refunds: pendingRefunds.data?.total };
  const info = TABS.find((t) => t[0] === tab);
  const canRefund = (r) =>
    r.transaction_id &&
    ['successful', 'pending', 'processing'].includes(r.our_status) &&
    (tab === 'mismatch' || tab === 'platform_only');

  const columns = [
    {
      key: 'ref',
      header: 'Order',
      primary: true,
      render: (r) => (
        <span className="min-w-0">
          <span className="block truncate font-medium">{r.product_name || '—'}</span>
          <span className="block truncate font-mono text-xs text-muted">
            {r.reference || r.provider_transaction_id || r.request_id}
          </span>
        </span>
      ),
    },
    {
      key: 'beneficiary',
      header: 'Beneficiary',
      hideOnMobile: true,
      render: (r) => (
        <span className="text-sm">
          {r.beneficiary || '—'}
          {r.user_email && <span className="block text-xs text-muted">{r.user_email}</span>}
        </span>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      render: (r) => (
        <span className="tabular-nums">
          {r.amount != null
            ? formatNaira(r.amount)
            : r.our_total != null
              ? formatNaira(r.our_total)
              : '—'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'VTpass / ours',
      render: (r) => (
        <span className="flex flex-wrap items-center gap-1.5">
          {r.vtpass_status ? <StatusBadge status={r.vtpass_status} /> : <Badge>none</Badge>}
          <span aria-hidden className="text-muted">
            /
          </span>
          {r.our_status ? <StatusBadge status={r.our_status} /> : <Badge>none</Badge>}
        </span>
      ),
    },
    {
      key: 'date',
      header: 'Date',
      hideOnMobile: true,
      render: (r) => (
        <span className="text-sm">
          {r.vtpass_date || r.our_date ? formatLagos(r.vtpass_date || r.our_date) : '—'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <span className="flex flex-wrap gap-2">
          {tab !== 'matched' && (r.request_id || r.transaction_id) && (
            <Button
              size="sm"
              variant="secondary"
              loading={run.pending && action?.row === r && action.kind === 'requery'}
              onClick={() => {
                setAction({ kind: 'requery', row: r, inline: true });
                run.run('requery', r);
              }}
            >
              Requery
            </Button>
          )}
          {canRefund(r) && (
            <Button
              size="sm"
              variant="danger"
              onClick={() => setAction({ kind: 'refund', row: r })}
            >
              Request refund
            </Button>
          )}
          {tab === 'vtpass_only' && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setAction({ kind: 'attach', row: r })}
            >
              Attach
            </Button>
          )}
          {tab !== 'matched' && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setAction({ kind: 'resolve', row: r })}
            >
              Resolve
            </Button>
          )}
        </span>
      ),
    },
  ];

  const meta = action && !action.inline ? ACTIONS[action.kind] : null;
  return (
    <div className="space-y-5">
      <div role="tablist" aria-label="Reconciliation" className="flex flex-wrap gap-2">
        {TABS.map(([key, label]) => (
          <button
            key={key}
            role="tab"
            type="button"
            aria-selected={tab === key}
            onClick={() => {
              setTab(key);
              setPage(1);
            }}
            className={cn(
              'flex items-center gap-2 rounded-full border px-4 py-2 text-[15px] font-medium',
              tab === key
                ? 'border-primary bg-primary/15 text-white'
                : 'border-line hover:border-line-strong',
            )}
          >
            {label}
            <Badge tone={key !== 'matched' && counts[key] ? 'count' : 'neutral'}>
              {counts[key] ?? '…'}
            </Badge>
          </button>
        ))}
      </div>
      {tab === 'refunds' ? (
        <RefundApprovals />
      ) : (
        <>
          <p className="text-[15px] text-muted">{info[2]}</p>
          {q.isError && <AdminError error={q.error} />}
          {run.error && action?.inline && <Callout tone="danger">{run.error.message}</Callout>}
          <Card padded={false} className="p-4" role="tabpanel" aria-label={info[1]}>
            <DataTable
              caption={info[1]}
              wide
              columns={columns}
              rows={q.data?.items || []}
              rowKey={tab === 'platform_only' ? 'transaction_id' : 'id'}
              loading={q.isPending}
              empty={{
                title: 'All clear',
                description:
                  tab === 'matched'
                    ? 'Import a VTpass export or run a requery import to compare records.'
                    : 'Nothing needs attention here.',
              }}
            />
            {q.data && q.data.counts[tab] > q.data.pageSize && (
              <nav aria-label="Pagination" className="mt-4 flex justify-between gap-3">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={page <= 1}
                  onClick={() => setPage(page - 1)}
                >
                  Previous
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={page * q.data.pageSize >= q.data.counts[tab]}
                  onClick={() => setPage(page + 1)}
                >
                  Next
                </Button>
              </nav>
            )}
          </Card>
        </>
      )}

      <Modal
        open={Boolean(meta)}
        onClose={() => !run.pending && setAction(null)}
        title={meta?.title}
        description={meta?.body}
        footer={
          <>
            <Button variant="secondary" onClick={() => setAction(null)} disabled={run.pending}>
              Cancel
            </Button>
            <Button
              variant={action?.kind === 'refund' ? 'danger' : 'primary'}
              loading={run.pending}
              onClick={() =>
                run.run(action.kind, action.row, {
                  note: note || undefined,
                  ...(action.kind === 'attach' ? { userId } : {}),
                })
              }
            >
              {meta?.cta}
            </Button>
          </>
        }
      >
        {action && (
          <div className="space-y-4">
            {run.error && !Object.keys(run.fields).length && (
              <Callout tone="danger">{run.error.message}</Callout>
            )}
            <p className="text-[15px]">
              {action.row.product_name} · {action.row.beneficiary} ·{' '}
              {formatNaira(action.row.our_total ?? action.row.amount ?? 0)}
            </p>
            {action.kind === 'attach' && (
              <Input
                label="Customer email or account ID"
                value={userId}
                onChange={(e) => setUserId(e.target.value)}
              />
            )}
            <Input
              label={action.kind === 'refund' ? 'Note (required)' : 'Note'}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              error={run.fields.note}
            />
          </div>
        )}
      </Modal>
    </div>
  );
}

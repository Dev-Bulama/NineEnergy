import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, CheckCircle2, Undo2, KeyRound, Copy } from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import {
  Card,
  Button,
  Badge,
  StatusBadge,
  Callout,
  Skeleton,
  Modal,
  useToast,
} from '../../../components/ui/index.js';
import { AdminPage, ActionModal, Facts } from '../../../components/admin/kit.jsx';
import { useCan, NoPermission } from '../../../components/admin/AdminGate.jsx';
import { api } from '../../../lib/api.js';
import { formatLagos } from '../../../lib/wallet.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';
import { refundQueueKey } from '../vtpass/RefundApprovals.jsx';

const SECRET_LABEL = {
  token: 'Token',
  bonusToken: 'Bonus token',
  tokens: 'Tokens',
  code: 'Code',
  cards: 'Cards',
  kct: 'Key change tokens',
};

export default function TransactionDetail() {
  const { reference } = useParams();
  const can = useCan();
  const qc = useQueryClient();
  const toast = useToast();
  const [action, setAction] = useState(null);
  const [secrets, setSecrets] = useState(null);
  const [requerying, setRequerying] = useState(false);
  const q = useQuery({
    queryKey: ['admin', 'transaction', reference],
    queryFn: () => api(`/admin/transactions/${reference}`),
    enabled: can('transactions.read'),
    retry: false,
  });
  const t = q.data?.transaction;
  useDocumentMeta(t ? `${t.reference} | Transactions | Admin` : 'Transaction | Admin');
  if (!can('transactions.read')) return <NoPermission />;
  const back = { to: '/admin/transactions', label: 'Transactions' };
  if (q.isError)
    return (
      <AdminPage title="Transaction" back={back}>
        <Callout tone="danger">{q.error.message}</Callout>
      </AdminPage>
    );
  if (!t)
    return (
      <div className="space-y-4">
        <Skeleton className="h-20" />
        <Skeleton className="h-80" />
      </div>
    );

  const manage = can('transactions.manage');
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['admin', 'transaction', reference] });
    qc.invalidateQueries({ queryKey: ['admin', 'transactions'] });
  };
  const post = (path, body) =>
    api(`/admin/transactions/${reference}/${path}`, { method: 'POST', body });
  const pendingRefund = t.refunds.find((r) => r.status === 'pending');
  const refundable = ['pending', 'processing', 'successful'].includes(t.status) && !pendingRefund;

  const requery = async () => {
    setRequerying(true);
    try {
      const r = await post('requery');
      toast.success(`VTpass says: ${r.status}.`);
      refresh();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setRequerying(false);
    }
  };
  const reveal = async () => {
    try {
      setSecrets((await post('reveal')).secrets);
    } catch (e) {
      toast.error(e.message);
    }
  };

  return (
    <AdminPage
      title={`${t.service.shortName} · ${formatNaira(t.total)}`}
      back={back}
      actions={
        manage && (
          <>
            {['pending', 'processing', 'successful'].includes(t.status) && (
              <Button variant="secondary" onClick={requery} loading={requerying}>
                <RefreshCw className="h-4 w-4" aria-hidden /> Requery VTpass
              </Button>
            )}
            {t.hasSecrets && (
              <Button variant="secondary" onClick={reveal}>
                <KeyRound className="h-4 w-4" aria-hidden /> Show token
              </Button>
            )}
            {!t.resolution && (
              <Button
                variant="secondary"
                onClick={() =>
                  setAction({
                    title: 'Mark as resolved?',
                    body: 'Clears the review flag and records how you handled it. This never moves money.',
                    cta: 'Mark resolved',
                    reason: 'required',
                    reasonLabel: 'What did you do?',
                    run: (note) => post('resolve', { note }),
                    done: 'Marked resolved.',
                  })
                }
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden /> Mark resolved
              </Button>
            )}
            {refundable && (
              <Button
                variant="danger"
                onClick={() =>
                  setAction({
                    title: `Request a ${formatNaira(t.total)} refund?`,
                    body: 'The refund goes to the customer’s wallet only after another staff member with approval rights approves it.',
                    cta: 'Request refund',
                    tone: 'danger',
                    reason: 'required',
                    reasonLabel: 'Why should this be refunded?',
                    run: (note) => post('refund', { note }),
                    done: 'Refund requested. It needs a second approval.',
                  })
                }
              >
                <Undo2 className="h-4 w-4" aria-hidden /> Request refund
              </Button>
            )}
          </>
        )
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={t.status} />
        {t.needsReview && !t.resolution && <Badge tone="warning">Needs review</Badge>}
        {t.resolution && <Badge tone="success">Resolved</Badge>}
        <Badge>{t.channel}</Badge>
        <span className="font-mono text-sm text-muted">{t.reference}</span>
      </div>
      {pendingRefund && (
        <Callout tone="warning" title="Refund waiting for approval">
          {pendingRefund.requestedBy} asked for a refund: “{pendingRefund.note}”.{' '}
          <Link to="/admin/transactions/refunds" className="font-medium underline">
            Open refund approvals
          </Link>
        </Callout>
      )}
      {t.resolution && (
        <Callout tone="success" title={`Resolved by ${t.resolution.by || 'staff'}`}>
          {t.resolution.note} · {formatLagos(t.resolution.at)}
        </Callout>
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <h2 className="mb-4 font-heading text-lg font-semibold">Order</h2>
          <div className="grid gap-x-10 gap-y-6 md:grid-cols-2">
            <Facts
              items={[
                ['Service', t.service.name],
                ['Category', t.service.categoryName],
                t.variation && ['Plan', t.variation],
                [
                  'Beneficiary',
                  <span key="b" className="font-mono">
                    {t.beneficiary}
                  </span>,
                ],
                t.phone && ['Phone', t.phone],
                t.quantity > 1 && ['Quantity', t.quantity],
                t.customerName && ['Name on account', t.customerName],
                t.customerAddress && ['Address', t.customerAddress],
                t.units && ['Units', t.units],
                ['Placed', formatLagos(t.createdAt)],
                ['Completed', t.completedAt ? formatLagos(t.completedAt) : '—'],
              ]}
            />
            <Facts
              items={[
                ['Face value', formatNaira(t.amount)],
                t.fee > 0 && ['Fee', formatNaira(t.fee)],
                t.discount > 0 && ['Discount', `−${formatNaira(t.discount)}`],
                t.promoDiscount > 0 && ['of which promo', formatNaira(t.promoDiscount)],
                [
                  'Charged to wallet',
                  <strong key="c" className="text-white">
                    {formatNaira(t.total)}
                  </strong>,
                ],
                ['VTpass cost', t.cost == null ? '—' : formatNaira(t.cost)],
                t.commission != null && ['Commission', formatNaira(t.commission)],
                ['Profit', t.profit == null ? '—' : formatNaira(t.profit)],
                t.cashback > 0 && ['Cashback paid', formatNaira(t.cashback)],
              ]}
            />
          </div>
        </Card>
        <Card>
          <h2 className="mb-4 font-heading text-lg font-semibold">Customer</h2>
          <Link
            to={`/admin/users/${t.user.id}`}
            className="font-medium text-primary underline-offset-2 hover:underline"
          >
            {t.user.name}
          </Link>
          <p className="mt-1 break-all text-[15px] text-muted">{t.user.email}</p>
          <p className="text-[15px] text-muted">{t.user.phone}</p>
          <Button
            as={Link}
            to={`/admin/transactions?user=${t.user.id}`}
            variant="secondary"
            size="sm"
            className="mt-4"
          >
            Their transactions
          </Button>
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="min-w-0 lg:col-span-2">
          <h2 className="mb-4 font-heading text-lg font-semibold">VTpass exchange</h2>
          <Facts
            className="mb-5"
            items={[
              [
                'Request ID',
                <span key="r" className="font-mono">
                  {t.requestId}
                </span>,
              ],
              ['VTpass transaction', t.provider.transactionId || '—'],
              [
                'Response',
                [t.provider.code, t.provider.status, t.provider.message]
                  .filter(Boolean)
                  .join(' · ') || 'No response yet',
              ],
              ['Sent', t.provider.calledAt ? formatLagos(t.provider.calledAt) : '—'],
              ['Requeries', t.provider.requeryAttempts],
            ]}
          />
          <JsonBlock title="Request we sent" value={t.provider.request} />
          <JsonBlock title="Last response from VTpass" value={t.provider.response} />
          <p className="mt-3 text-sm text-muted">
            Tokens and PINs are removed from stored responses. Use “Show token” to read one to a
            customer; that is logged.
          </p>
        </Card>
        <Card>
          <h2 className="mb-4 font-heading text-lg font-semibold">Timeline</h2>
          {!t.events.length && (
            <p className="text-[15px] text-muted">No status changes recorded.</p>
          )}
          <ol className="relative space-y-4 border-l border-line pl-5 empty:hidden">
            {t.events.map((e, i) => (
              <li key={i} className="relative">
                <span
                  aria-hidden
                  className="absolute -left-[1.6rem] top-1.5 h-2.5 w-2.5 rounded-full bg-primary"
                />
                <p className="font-medium capitalize">{e.status.replace(/_/g, ' ')}</p>
                {e.note && <p className="text-sm text-muted">{e.note}</p>}
                <p className="text-xs text-muted">
                  {formatLagos(e.at)}
                  {e.by ? ` · ${e.by}` : ''}
                </p>
              </li>
            ))}
          </ol>
        </Card>
      </div>

      {(t.refunds.length > 0 || t.ledger.length > 0) && (
        <div className="grid gap-5 lg:grid-cols-2">
          {t.refunds.length > 0 && (
            <Card>
              <h2 className="mb-4 font-heading text-lg font-semibold">Refund requests</h2>
              <ul className="divide-y divide-line">
                {t.refunds.map((r) => (
                  <li key={r.id} className="flex items-start justify-between gap-3 py-3">
                    <span className="min-w-0 text-[15px]">
                      {formatNaira(r.amount)} · “{r.note}”
                      <span className="block text-sm text-muted">
                        by {r.requestedBy}
                        {r.decidedBy ? ` · decided by ${r.decidedBy}` : ''}
                        {r.decisionNote ? ` (“${r.decisionNote}”)` : ''}
                      </span>
                    </span>
                    <StatusBadge status={r.status} />
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {t.ledger.length > 0 && (
            <Card>
              <h2 className="mb-4 font-heading text-lg font-semibold">Ledger postings</h2>
              <ul className="divide-y divide-line">
                {t.ledger.map((l) => (
                  <li key={l.reference} className="py-3 text-[15px]">
                    <span className="font-medium capitalize">{l.type.replace(/_/g, ' ')}</span>
                    <span className="block text-sm text-muted">{l.description}</span>
                    <Link
                      to={`/admin/wallet?tab=ledger&q=${l.reference}`}
                      className="font-mono text-xs text-primary"
                    >
                      {l.reference}
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}

      <ActionModal
        action={action}
        onClose={() => setAction(null)}
        onDone={(_, a) => {
          toast.success(a.done);
          refresh();
          qc.invalidateQueries({ queryKey: refundQueueKey });
        }}
      />
      <Modal
        open={Boolean(secrets)}
        onClose={() => setSecrets(null)}
        title="Token and codes"
        description="Only read these to the account holder. This view was logged."
        footer={<Button onClick={() => setSecrets(null)}>Done</Button>}
      >
        {secrets && <SecretList secrets={secrets} />}
      </Modal>
    </AdminPage>
  );
}

function SecretList({ secrets }) {
  const toast = useToast();
  const entries = Object.entries(secrets).filter(([, v]) => v != null && v !== '');
  return (
    <dl className="space-y-3">
      {entries.map(([k, v]) => {
        const text =
          typeof v === 'string'
            ? v
            : Array.isArray(v) && v.every((x) => typeof x === 'string')
              ? v.join('\n')
              : JSON.stringify(v, null, 2);
        return (
          <div key={k} className="rounded-xl border border-line bg-surface-2 p-3">
            <dt className="text-sm text-muted">{SECRET_LABEL[k] || k}</dt>
            <dd className="mt-1 flex items-start justify-between gap-3">
              <span className="whitespace-pre-wrap break-all font-mono text-lg">{text}</span>
              <Button
                size="icon"
                variant="ghost"
                aria-label={`Copy ${SECRET_LABEL[k] || k}`}
                onClick={() =>
                  navigator.clipboard?.writeText(text).then(() => toast.success('Copied.'))
                }
              >
                <Copy className="h-4 w-4" aria-hidden />
              </Button>
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function JsonBlock({ title, value }) {
  return (
    <details className="group mt-3 rounded-xl border border-line bg-surface-2" open>
      <summary className="cursor-pointer select-none px-4 py-3 text-[15px] font-medium">
        {title}
      </summary>
      <pre className="max-h-80 overflow-auto border-t border-line px-4 py-3 font-mono text-[13px] leading-relaxed text-white/90">
        {value ? JSON.stringify(value, null, 2) : 'Nothing recorded.'}
      </pre>
    </details>
  );
}

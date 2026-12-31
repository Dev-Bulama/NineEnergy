import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Coins,
  Wallet,
  Landmark,
  Clock,
  ShieldCheck,
  ShieldAlert,
  Search,
  Plus,
  Check,
  X,
} from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import {
  Card,
  Button,
  Input,
  Select,
  StatCard,
  StatusBadge,
  Badge,
  Callout,
  DataTable,
  Skeleton,
  useToast,
} from '../../../components/ui/index.js';
import {
  AdminPage,
  ActionModal,
  Tabs,
  Pagination,
  useDebounced,
} from '../../../components/admin/kit.jsx';
import { useCan, NoPermission } from '../../../components/admin/AdminGate.jsx';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../lib/auth.jsx';
import { formatLagos, lagosToday } from '../../../lib/wallet.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';
import { cn } from '../../../lib/cn.js';
import NewAdjustment from './NewAdjustment.jsx';
import ExportButtons from '../../../components/admin/ExportButtons.jsx';
import Withdrawals from './Withdrawals.jsx';
import { useBootstrap } from '../../../lib/queries.js';

const TABS = [
  { value: 'overview', label: 'Overview' },
  { value: 'fundings', label: 'Fundings' },
  { value: 'adjustments', label: 'Adjustments' },
  { value: 'withdrawals', label: 'Withdrawals' },
  { value: 'ledger', label: 'Ledger' },
  { value: 'reconciliation', label: 'Reconciliation' },
];

export default function Wallets() {
  useDocumentMeta('Wallets | Admin');
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.value === params.get('tab')) ? params.get('tab') : 'overview';
  const overview = useQuery({
    queryKey: ['admin', 'wallet', 'overview'],
    queryFn: () => api('/admin/wallet/overview'),
    enabled: can('wallet.read'),
  });
  const withdrawalsOn = useBootstrap().data?.features?.withdrawals;
  if (!can('wallet.read')) return <NoPermission />;
  // Withdrawals are hidden while switched off, unless requests are still waiting.
  const tabs = TABS.filter(
    (t) => t.value !== 'withdrawals' || withdrawalsOn || overview.data?.pendingWithdrawals > 0,
  );
  const counts = {
    adjustments: overview.data?.pendingAdjustments,
    withdrawals: overview.data?.pendingWithdrawals,
    fundings: overview.data?.fundingsInReview || undefined,
  };
  return (
    <AdminPage
      title="Wallets"
      description="Customer balances, fundings, manual adjustments and the ledger behind them."
    >
      <Tabs
        label="Wallet sections"
        value={tab}
        onChange={(v) => setParams(v === 'overview' ? {} : { tab: v })}
        tabs={tabs.map((t) => ({ ...t, count: counts[t.value] || undefined }))}
      />
      <div role="tabpanel" aria-label={TABS.find((t) => t.value === tab).label}>
        {tab === 'overview' && <Overview q={overview} />}
        {tab === 'fundings' && <Fundings />}
        {tab === 'adjustments' && <Adjustments />}
        {tab === 'withdrawals' && <Withdrawals />}
        {tab === 'ledger' && <Ledger />}
        {tab === 'reconciliation' && <Reconciliation />}
      </div>
    </AdminPage>
  );
}

function Overview({ q }) {
  const [check, setCheck] = useState(null);
  const [checking, setChecking] = useState(false);
  const d = q.data;
  if (q.isError) return <Callout tone="danger">{q.error.message}</Callout>;
  if (!d) return <Skeleton className="h-72" />;
  const runCheck = async () => {
    setChecking(true);
    try {
      setCheck(await api('/admin/wallet/integrity'));
    } finally {
      setChecking(false);
    }
  };
  return (
    <div className="space-y-5">
      <ExportButtons path="/admin/wallet/export/overview" name="customer-wallets" />
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5">
        <li>
          <StatCard
            icon={Wallet}
            label="Total in customer wallets"
            value={formatNaira(d.wallets.total)}
            hint={`${d.wallets.funded.toLocaleString()} of ${d.wallets.count.toLocaleString()} wallets hold money`}
          />
        </li>
        <li>
          <StatCard
            icon={Landmark}
            label="Funded today"
            value={formatNaira(d.fundingsToday.amount)}
            hint={`${d.fundingsToday.count} ${d.fundingsToday.count === 1 ? 'payment' : 'payments'} · ${formatNaira(d.fundingsToday.fee)} fees`}
          />
        </li>
        {d.fees && (
          <li>
            <StatCard
              icon={Coins}
              label="Funding fees earned"
              value={formatNaira(d.fees.total)}
              hint={`All time · today ${formatNaira(d.fees.today)} · this month ${formatNaira(d.fees.month)}`}
            />
          </li>
        )}
        <li>
          <StatCard
            icon={Clock}
            label="Adjustments to approve"
            value={String(d.pendingAdjustments)}
            hint={`${d.fundingsInReview} fundings held for review`}
          />
        </li>
        <li>
          <StatCard
            icon={d.wallets.negative ? ShieldAlert : ShieldCheck}
            label="Negative balances"
            value={String(d.wallets.negative)}
            hint={d.wallets.negative ? 'Investigate now' : 'The ledger blocks overdrafts'}
          />
        </li>
      </ul>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card padded={false} className="p-4">
          <h2 className="mb-3 px-1 font-heading text-lg font-semibold">System accounts</h2>
          <p className="mb-3 px-1 text-sm text-muted">
            The other side of every wallet movement. Negative means money that has come in
            (customers’ funds, sales); positive means money paid out.
          </p>
          <DataTable
            caption="System accounts"
            rowKey="code"
            rows={d.system}
            columns={[
              {
                key: 'name',
                header: 'Account',
                primary: true,
                render: (a) => (
                  <span>
                    <span className="block font-medium">{a.name}</span>
                    <span className="block font-mono text-xs text-muted">{a.code}</span>
                  </span>
                ),
              },
              {
                key: 'balance',
                header: 'Balance',
                align: 'right',
                render: (a) => <span className="tabular-nums">{formatNaira(a.balance)}</span>,
              },
            ]}
          />
        </Card>
        <Card>
          <h2 className="mb-2 font-heading text-lg font-semibold">Ledger integrity</h2>
          <p className="text-[15px] text-muted">
            Checks that every journal balances to zero and every wallet’s balance equals the sum of
            its entries. It also runs every night.
          </p>
          <Button className="mt-4" variant="secondary" onClick={runCheck} loading={checking}>
            Run check now
          </Button>
          {check && (
            <Callout
              className="mt-4"
              tone={check.ok ? 'success' : 'danger'}
              title={check.ok ? 'All balanced' : 'Problems found'}
            >
              {check.checkedWallets.toLocaleString()} wallets checked.{' '}
              {!check.ok &&
                `${check.unbalancedJournals.length} unbalanced journals, ${check.walletMismatches.length} wallet mismatches.`}
            </Callout>
          )}
        </Card>
      </div>
    </div>
  );
}

const FUNDING_STATUS = [
  { value: '', label: 'Any status' },
  { value: 'successful', label: 'Successful' },
  { value: 'review', label: 'Held for review' },
  { value: 'pending', label: 'Pending' },
  { value: 'initiated', label: 'Started' },
  { value: 'failed', label: 'Failed' },
  { value: 'abandoned', label: 'Abandoned' },
];

function Fundings() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const search = useDebounced(q.trim());
  const [status, setStatus] = useState(params.get('status') || '');
  const [channel, setChannel] = useState('');
  const [page, setPage] = useState(1);
  const qs = new URLSearchParams(
    Object.entries({ q: search.length >= 2 ? search : '', status, channel, page }).filter(
      ([, v]) => v,
    ),
  ).toString();
  const list = useQuery({
    queryKey: ['admin', 'wallet', 'fundings', qs],
    queryFn: () => api(`/admin/wallet/fundings?${qs}`),
    placeholderData: (p) => p,
  });
  const columns = [
    {
      key: 'user',
      header: 'Customer',
      primary: true,
      render: (f) => (
        <Link to={`/admin/users/${f.user.id}`} className="block min-w-0 hover:text-primary">
          <span className="block truncate font-medium">{f.user.name}</span>
          <span className="block truncate font-mono text-xs text-muted">{f.reference}</span>
        </Link>
      ),
    },
    {
      key: 'channel',
      header: 'Method',
      render: (f) => (
        <span className="text-sm">
          {f.channel === 'virtual_account' ? 'Bank transfer' : 'Checkout'}
          {f.method && <span className="block text-xs text-muted">{f.method}</span>}
        </span>
      ),
    },
    {
      key: 'amount',
      header: 'Credited',
      align: 'right',
      render: (f) => (
        <span className="tabular-nums">
          {formatNaira(f.amount)}
          {f.fee > 0 && <span className="block text-xs text-muted">+{formatNaira(f.fee)} fee</span>}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (f) => (
        <span>
          <StatusBadge status={f.status} />
          {f.failureReason && (
            <span className="mt-1 block max-w-[14rem] text-xs text-muted">{f.failureReason}</span>
          )}
        </span>
      ),
    },
    {
      key: 'date',
      header: 'Date',
      hideOnMobile: true,
      render: (f) => (
        <span className="whitespace-nowrap text-sm text-muted">
          {formatLagos(f.paidAt || f.createdAt)}
        </span>
      ),
    },
  ];
  const s = list.data?.summary;
  return (
    <Card padded={false} className="space-y-4 p-4">
      <ExportButtons
        path="/admin/wallet/export/fundings"
        name="fundings"
        filters={{ q: search.length >= 2 ? search : '', status, channel }}
      />
      <div className="grid gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <Input
          label="Search"
          placeholder="Reference or customer"
          leftIcon={Search}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
        />
        <Select
          label="Status"
          options={FUNDING_STATUS}
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
            setParams({ tab: 'fundings' }, { replace: true });
          }}
        />
        <Select
          label="Method"
          options={[
            { value: '', label: 'All methods' },
            { value: 'checkout', label: 'Checkout' },
            { value: 'virtual_account', label: 'Bank transfer' },
          ]}
          value={channel}
          onChange={(e) => {
            setChannel(e.target.value);
            setPage(1);
          }}
        />
      </div>
      {s && (
        <p className="text-sm text-muted">
          {s.count.toLocaleString()} fundings · {formatNaira(s.credited)} credited ·{' '}
          {formatNaira(s.fees)} in fees
        </p>
      )}
      <DataTable
        caption="Fundings"
        wide
        columns={columns}
        rows={list.data?.items || []}
        rowKey="reference"
        loading={list.isPending}
        empty={{ title: 'No fundings', description: 'Wallet top-ups will appear here.' }}
      />
      {list.data && <Pagination {...list.data} page={page} onPage={setPage} />}
    </Card>
  );
}

function Adjustments() {
  const can = useCan();
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [status, setStatus] = useState('pending');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [action, setAction] = useState(null);
  const list = useQuery({
    queryKey: ['admin', 'wallet', 'adjustments', status, page],
    queryFn: () => api(`/admin/wallet/adjustments?status=${status}&page=${page}`),
    placeholderData: (p) => p,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin', 'wallet'] });
  const decide = (a, approve) =>
    setAction({
      title: approve
        ? `Approve a ${formatNaira(a.amount)} ${a.direction}?`
        : 'Reject this adjustment?',
      body: approve
        ? `${a.direction === 'credit' ? 'Adds' : 'Takes'} ${formatNaira(a.amount)} ${a.direction === 'credit' ? 'to' : 'from'} ${a.user.name}’s wallet straight away. Requested by ${a.requestedBy}: “${a.reason}”.`
        : 'Nothing moves. The requester can see your reason.',
      cta: approve ? 'Approve' : 'Reject',
      tone: approve ? undefined : 'danger',
      reason: approve ? 'optional' : 'required',
      run: (note) =>
        api(`/admin/wallet-adjustments/${a.id}/${approve ? 'approve' : 'reject'}`, {
          method: 'POST',
          body: { note: note || undefined },
        }),
      done: approve ? 'Approved and posted to the wallet.' : 'Adjustment rejected.',
    });
  const canApprove = can('wallet.credit.approve');
  const columns = [
    {
      key: 'user',
      header: 'Customer',
      primary: true,
      render: (a) => (
        <Link to={`/admin/users/${a.user.id}`} className="block min-w-0 hover:text-primary">
          <span className="block truncate font-medium">{a.user.name}</span>
          <span className="block truncate text-xs text-muted">{a.user.email}</span>
        </Link>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      render: (a) => (
        <span
          className={cn('font-semibold tabular-nums', a.direction === 'credit' && 'text-success')}
        >
          {a.direction === 'credit' ? '+' : '−'}
          {formatNaira(a.amount)}
        </span>
      ),
    },
    {
      key: 'reason',
      header: 'Reason',
      render: (a) => (
        <span className="text-sm">
          {a.reason}
          <span className="block text-xs text-muted">
            by {a.requestedBy} · {formatLagos(a.createdAt)}
          </span>
        </span>
      ),
    },
    status === 'pending'
      ? {
          key: 'actions',
          header: 'Decision',
          render: (a) =>
            !canApprove ? (
              <span className="text-sm text-muted">Waiting for an approver</span>
            ) : a.requestedById === user.id ? (
              <span className="text-sm text-muted">Your request: someone else approves</span>
            ) : (
              <span className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => decide(a, true)}>
                  <Check className="h-4 w-4" aria-hidden /> Approve
                </Button>
                <Button size="sm" variant="danger" onClick={() => decide(a, false)}>
                  <X className="h-4 w-4" aria-hidden /> Reject
                </Button>
              </span>
            ),
        }
      : {
          key: 'decision',
          header: 'Decision',
          render: (a) => (
            <span className="text-sm">
              <StatusBadge status={a.status} />
              <span className="mt-1 block text-xs text-muted">
                {a.decidedBy}
                {a.decisionNote ? ` · “${a.decisionNote}”` : ''}
              </span>
            </span>
          ),
        },
  ];
  return (
    <div className="space-y-4">
      <ExportButtons
        path="/admin/wallet/export/adjustments"
        name="adjustments"
        filters={{ status }}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          label="Adjustment status"
          value={status}
          onChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
          tabs={[
            { value: 'pending', label: 'Waiting' },
            { value: 'approved', label: 'Approved' },
            { value: 'rejected', label: 'Rejected' },
          ]}
        />
        {can('wallet.credit.request') && (
          <Button onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" aria-hidden /> New adjustment
          </Button>
        )}
      </div>
      <Callout tone="info">
        Manual credits and debits need two people: one requests, a different staff member with
        approval rights approves. Nothing moves until then.
      </Callout>
      <Card padded={false} className="p-4">
        <DataTable
          caption="Wallet adjustments"
          wide
          columns={columns}
          rows={list.data?.items || []}
          loading={list.isPending}
          empty={{
            title: status === 'pending' ? 'Nothing waiting' : 'None yet',
            description: 'Manual credits and debits appear here.',
          }}
        />
        {list.data && <Pagination {...list.data} page={page} onPage={setPage} />}
      </Card>
      <NewAdjustment
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={() => {
          toast.success('Requested. A second staff member must approve it.');
          setStatus('pending');
          refresh();
        }}
      />
      <ActionModal
        action={action}
        onClose={() => setAction(null)}
        onDone={(_, a) => {
          toast.success(a.done);
          refresh();
        }}
      />
    </div>
  );
}

const LEDGER_TYPES = [
  ['', 'All types'],
  ['funding', 'Funding'],
  ['purchase', 'Purchase'],
  ['refund', 'Refund'],
  ['settlement', 'Settlement'],
  ['manual_credit', 'Manual credit'],
  ['manual_debit', 'Manual debit'],
  ['cashback', 'Cashback'],
  ['cashback_reversal', 'Cashback clawback'],
  ['referral', 'Referral bonus'],
  ['loyalty', 'Loyalty points'],
  ['bonus', 'Bonus'],
  ['reversal', 'Reversal'],
].map(([value, label]) => ({ value, label }));

function Ledger() {
  const [params] = useSearchParams();
  const [q, setQ] = useState(params.get('q') || '');
  const search = useDebounced(q.trim());
  const [type, setType] = useState('');
  const [page, setPage] = useState(1);
  const qs = new URLSearchParams(
    Object.entries({ q: search.length >= 2 ? search : '', type, page }).filter(([, v]) => v),
  ).toString();
  const list = useQuery({
    queryKey: ['admin', 'wallet', 'ledger', qs],
    queryFn: () => api(`/admin/wallet/ledger?${qs}`),
    placeholderData: (p) => p,
  });
  return (
    <div className="space-y-4">
      <ExportButtons
        path="/admin/wallet/export/ledger"
        name="ledger"
        filters={{ q: search.length >= 2 ? search : '', type }}
      />
      <Card padded={false} className="grid gap-3 p-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Input
          label="Search"
          placeholder="Journal reference or description"
          leftIcon={Search}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
        />
        <Select
          label="Type"
          options={LEDGER_TYPES}
          value={type}
          onChange={(e) => {
            setType(e.target.value);
            setPage(1);
          }}
        />
      </Card>
      {list.isPending ? (
        <Skeleton className="h-72" />
      ) : !list.data?.items.length ? (
        <Card className="text-center text-muted">No journals match.</Card>
      ) : (
        <ul className="space-y-3">
          {list.data.items.map((j) => (
            <li key={j.reference}>
              <Card padded={false} className="p-4">
                <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium">{j.description}</p>
                    <p className="font-mono text-xs text-muted">
                      {j.reference} · {formatLagos(j.createdAt)}
                    </p>
                  </div>
                  <Badge>{j.type.replace(/_/g, ' ')}</Badge>
                </div>
                <table className="w-full text-sm">
                  <caption className="sr-only">Entries for {j.reference}</caption>
                  <thead className="text-left text-muted">
                    <tr>
                      <th scope="col" className="py-1 font-medium">
                        Account
                      </th>
                      <th scope="col" className="py-1 text-right font-medium">
                        Amount
                      </th>
                      <th scope="col" className="hidden py-1 text-right font-medium sm:table-cell">
                        Balance after
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {j.entries.map((e, i) => (
                      <tr key={i} className="border-t border-line/60">
                        <td className="py-1.5 pr-3">
                          {e.userId ? (
                            <Link to={`/admin/users/${e.userId}`} className="hover:text-primary">
                              {e.account}
                            </Link>
                          ) : (
                            e.account
                          )}
                        </td>
                        <td
                          className={cn(
                            'whitespace-nowrap py-1.5 pl-2 text-right tabular-nums',
                            e.amount > 0 && 'text-success',
                          )}
                        >
                          {e.amount > 0 ? '+' : '−'}
                          {formatNaira(Math.abs(e.amount))}
                        </td>
                        <td className="hidden whitespace-nowrap py-1.5 pl-2 text-right tabular-nums text-muted sm:table-cell">
                          {formatNaira(e.balanceAfter)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            </li>
          ))}
        </ul>
      )}
      {list.data && <Pagination {...list.data} page={page} onPage={setPage} />}
    </div>
  );
}

const TYPE_LABEL = Object.fromEntries(LEDGER_TYPES.map((t) => [t.value, t.label]));

function Reconciliation() {
  const today = lagosToday();
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const q = useQuery({
    queryKey: ['admin', 'wallet', 'reconciliation', from, to],
    queryFn: () => api(`/admin/wallet/reconciliation?from=${from}&to=${to}`),
    enabled: Boolean(from && to && from <= to),
    retry: false,
  });
  const r = q.data;

  return (
    <div className="space-y-4">
      <Card padded={false} className="flex flex-wrap items-end gap-3 p-4">
        <Input
          label="From"
          type="date"
          value={from}
          max={to}
          onChange={(e) => setFrom(e.target.value)}
        />
        <Input
          label="To"
          type="date"
          value={to}
          min={from}
          onChange={(e) => setTo(e.target.value)}
        />
        <ExportButtons
          path="/admin/wallet/export/reconciliation"
          name="wallet-reconciliation"
          filters={{ from, to }}
          className="flex flex-wrap gap-2"
        />
      </Card>
      {q.isError && <Callout tone="danger">{q.error.message}</Callout>}
      {!r ? (
        q.isPending && <Skeleton className="h-72" />
      ) : (
        <>
          <Callout
            tone={r.balanced && r.integrity.ok && !r.fundings.difference ? 'success' : 'danger'}
            title={
              r.balanced && r.integrity.ok && !r.fundings.difference
                ? 'Wallets reconcile'
                : 'Something doesn’t add up'
            }
          >
            Opening {formatNaira(r.opening)} + movements {formatNaira(r.net)} = closing{' '}
            {formatNaira(r.closing)}. Ledger integrity: {r.integrity.ok ? 'OK' : 'problems found'}.
            Gateway vs ledger fundings:{' '}
            {r.fundings.difference ? formatNaira(r.fundings.difference) + ' apart' : 'match'}.
          </Callout>
          <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <Card padded={false} className="overflow-x-auto p-4">
              <table className="w-full text-[15px]">
                <caption className="sr-only">Wallet movements</caption>
                <thead>
                  <tr className="border-b border-line text-left">
                    <th scope="col" className="py-2 pr-3 font-medium">
                      Movement
                    </th>
                    <th scope="col" className="py-2 pr-3 text-right font-medium">
                      Credits
                    </th>
                    <th scope="col" className="py-2 pr-3 text-right font-medium">
                      Debits
                    </th>
                    <th scope="col" className="py-2 text-right font-medium">
                      Net
                    </th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  <tr className="border-b border-line/60">
                    <th scope="row" className="py-2 text-left font-medium">
                      Opening balance
                    </th>
                    <td colSpan={2} />
                    <td className="py-2 text-right font-semibold">{formatNaira(r.opening)}</td>
                  </tr>
                  {r.movements.map((m) => (
                    <tr key={m.type} className="border-b border-line/60">
                      <th scope="row" className="py-2 text-left font-normal">
                        {TYPE_LABEL[m.type] || m.type}
                        <span className="ml-2 text-xs text-muted">{m.count.toLocaleString()}</span>
                      </th>
                      <td className="py-2 pr-3 text-right">{formatNaira(m.credits)}</td>
                      <td className="py-2 pr-3 text-right">{formatNaira(m.debits)}</td>
                      <td className="py-2 text-right">{formatNaira(m.net)}</td>
                    </tr>
                  ))}
                  <tr>
                    <th scope="row" className="py-2 text-left font-medium">
                      Closing balance
                    </th>
                    <td colSpan={2} />
                    <td className="py-2 text-right font-semibold">{formatNaira(r.closing)}</td>
                  </tr>
                </tbody>
              </table>
            </Card>
            <Card>
              <h2 className="mb-3 font-heading text-lg font-semibold">Gateway check</h2>
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-[15px]">
                <dt className="text-muted">Paystack payments</dt>
                <dd className="text-right tabular-nums">
                  {r.fundings.gatewayCount.toLocaleString()} ·{' '}
                  {formatNaira(r.fundings.gatewayAmount)}
                </dd>
                <dt className="text-muted">Ledger funding credits</dt>
                <dd className="text-right tabular-nums">{formatNaira(r.fundings.ledgerAmount)}</dd>
                <dt className="text-muted">Difference</dt>
                <dd className="text-right font-semibold tabular-nums">
                  {formatNaira(r.fundings.difference)}
                </dd>
              </dl>
              <p className="mt-3 text-sm text-muted">
                A payment confirmed near midnight can land on either side of the boundary, so a
                small difference at the edges of a range can be normal.
              </p>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

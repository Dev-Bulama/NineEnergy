import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Percent, Coins, Plus, Pencil, Pause, Play, Trash2 } from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import {
  Card,
  Button,
  Input,
  Modal,
  Callout,
  StatCard,
  DataTable,
  useToast,
} from '../../../components/ui/index.js';
import {
  ActionModal,
  toLagosInput,
  fromLagosInput,
  toKobo,
  fromKobo,
} from '../../../components/admin/kit.jsx';
import { api } from '../../../lib/api.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { StateBadge, ScopePicker, pct, windowText } from './shared.jsx';

export default function CashbackRules() {
  const qc = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState(null);
  const [action, setAction] = useState(null);
  const list = useQuery({
    queryKey: ['admin', 'cashback-rules'],
    queryFn: () => api('/admin/cashback-rules'),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin', 'cashback-rules'] });
  const items = list.data?.items || [];
  const live = items.filter((r) => r.state === 'active').length;
  const paid = list.data?.summary.last30Days;

  const columns = [
    {
      key: 'name',
      header: 'Rule',
      primary: true,
      render: (r) => (
        <span className="block min-w-0">
          <span className="block font-medium">{r.name}</span>
          <span className="block text-sm text-muted">{r.scope.name}</span>
        </span>
      ),
    },
    {
      key: 'rate',
      header: 'Cashback',
      render: (r) => (
        <span className="text-sm">
          {pct(r.percentBp)}
          {r.cap != null && <span className="text-muted"> · up to {formatNaira(r.cap)}</span>}
          {r.minAmount > 0 && (
            <span className="block text-xs text-muted">on {formatNaira(r.minAmount)}+</span>
          )}
        </span>
      ),
    },
    {
      key: 'window',
      header: 'Dates',
      hideOnMobile: true,
      render: (r) => <span className="text-sm">{windowText(r.startsAt, r.endsAt)}</span>,
    },
    { key: 'state', header: 'State', render: (r) => <StateBadge state={r.state} /> },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      render: (r) => (
        <span className="flex justify-end gap-1">
          <Button
            size="icon"
            variant="ghost"
            aria-label={`Edit ${r.name}`}
            onClick={() => setEditing(r)}
          >
            <Pencil className="h-4 w-4" aria-hidden />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            aria-label={`${r.isActive ? 'Pause' : 'Resume'} ${r.name}`}
            onClick={() =>
              setAction({
                title: r.isActive ? `Pause “${r.name}”?` : `Resume “${r.name}”?`,
                body: r.isActive
                  ? 'New purchases stop earning this cashback. Cashback already paid stays.'
                  : 'Qualifying purchases earn this cashback again.',
                cta: r.isActive ? 'Pause rule' : 'Resume rule',
                run: () =>
                  api(`/admin/cashback-rules/${r.id}`, {
                    method: 'PATCH',
                    body: { isActive: !r.isActive },
                  }),
                done: r.isActive ? 'Rule paused' : 'Rule resumed',
              })
            }
          >
            {r.isActive ? (
              <Pause className="h-4 w-4" aria-hidden />
            ) : (
              <Play className="h-4 w-4" aria-hidden />
            )}
          </Button>
          <Button
            size="icon"
            variant="ghost"
            aria-label={`Delete ${r.name}`}
            onClick={() =>
              setAction({
                title: `Delete “${r.name}”?`,
                body: 'Cashback already paid under this rule stays in customers’ wallets.',
                cta: 'Delete rule',
                tone: 'danger',
                run: () => api(`/admin/cashback-rules/${r.id}`, { method: 'DELETE' }),
                done: 'Rule deleted',
              })
            }
          >
            <Trash2 className="h-4 w-4" aria-hidden />
          </Button>
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <ul className="grid gap-4 sm:grid-cols-2">
        <li>
          <StatCard icon={Percent} label="Live rules" value={list.data ? String(live) : '—'} />
        </li>
        <li>
          <StatCard
            icon={Coins}
            label="Cashback paid, last 30 days"
            value={paid ? formatNaira(paid.total) : '—'}
            hint={paid ? `${paid.count.toLocaleString()} purchases` : undefined}
          />
        </li>
      </ul>
      <Card padded={false} className="p-4">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-2xl text-sm text-muted">
            When several rules match a purchase, the most specific one wins (service, then category,
            then all services). Cashback is paid when the order succeeds and taken back if it’s
            refunded.
          </p>
          <Button leftIcon={Plus} onClick={() => setEditing('new')}>
            New rule
          </Button>
        </div>
        {list.isError ? (
          <Callout tone="danger">{list.error.message}</Callout>
        ) : (
          <DataTable
            wide
            caption="Cashback rules"
            loading={list.isLoading}
            rows={items}
            columns={columns}
            empty={{
              icon: Percent,
              title: 'No cashback rules',
              description: 'Add a rule to pay customers back a share of what they spend.',
            }}
          />
        )}
      </Card>
      <RuleForm
        rule={editing === 'new' ? null : editing}
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        onSaved={(r, isNew) => {
          toast.success(isNew ? 'Rule created' : 'Rule saved');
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

const blank = {
  name: '',
  percent: '',
  cap: '',
  minAmount: '',
  scope: { type: 'all' },
  startsAt: '',
  endsAt: '',
};
const fromRule = (r) =>
  r
    ? {
        name: r.name,
        percent: String(r.percentBp / 100),
        cap: fromKobo(r.cap),
        minAmount: r.minAmount ? fromKobo(r.minAmount) : '',
        scope: r.scope.type === 'all' ? { type: 'all' } : { type: r.scope.type, id: r.scope.id },
        startsAt: toLagosInput(r.startsAt),
        endsAt: toLagosInput(r.endsAt),
      }
    : blank;

function RuleForm({ rule, open, onClose, onSaved }) {
  const [f, setF] = useState(blank);
  const [loadedFor, setLoadedFor] = useState(undefined);
  const key = open ? (rule?.id ?? 'new') : undefined;
  if (key !== loadedFor) {
    setLoadedFor(key);
    setF(fromRule(rule));
  }
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e?.target ? e.target.value : e }));
  const submit = useSubmit(async () => {
    const body = {
      name: f.name.trim(),
      percentBp: Math.round(Number(f.percent) * 100),
      cap: toKobo(f.cap),
      minAmount: toKobo(f.minAmount) || 0,
      scope: f.scope,
      startsAt: fromLagosInput(f.startsAt),
      endsAt: fromLagosInput(f.endsAt),
    };
    const saved = rule
      ? await api(`/admin/cashback-rules/${rule.id}`, { method: 'PATCH', body })
      : await api('/admin/cashback-rules', { method: 'POST', body });
    onSaved(saved, !rule);
    onClose();
  });
  const fe = submit.fields;
  return (
    <Modal
      open={open}
      onClose={() => !submit.pending && onClose()}
      title={rule ? 'Edit cashback rule' : 'New cashback rule'}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submit.pending}>
            Cancel
          </Button>
          <Button onClick={() => submit.run()} loading={submit.pending}>
            {rule ? 'Save changes' : 'Create rule'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {submit.error && !Object.keys(fe).length && (
          <Callout tone="danger">{submit.error.message}</Callout>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Name"
            required
            value={f.name}
            onChange={set('name')}
            error={fe.name}
            maxLength={100}
          />
          <ScopePicker value={f.scope} onChange={set('scope')} error={fe.scope} />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Input
            label="Cashback (%)"
            type="number"
            inputMode="decimal"
            min="0"
            max="50"
            step="0.01"
            required
            value={f.percent}
            onChange={set('percent')}
            hint="Up to 50%"
            error={fe.percentBp}
          />
          <Input
            label="Cap per purchase (₦)"
            type="number"
            inputMode="decimal"
            min="0"
            value={f.cap}
            onChange={set('cap')}
            hint="Blank for no cap"
            error={fe.cap}
          />
          <Input
            label="Minimum purchase (₦)"
            type="number"
            inputMode="decimal"
            min="0"
            value={f.minAmount}
            onChange={set('minAmount')}
            error={fe.minAmount}
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Starts (Lagos time)"
            type="datetime-local"
            value={f.startsAt}
            onChange={set('startsAt')}
            hint="Blank to start now"
            error={fe.startsAt}
          />
          <Input
            label="Ends (Lagos time)"
            type="datetime-local"
            value={f.endsAt}
            onChange={set('endsAt')}
            hint="Blank for no end"
            error={fe.endsAt}
          />
        </div>
      </div>
    </Modal>
  );
}

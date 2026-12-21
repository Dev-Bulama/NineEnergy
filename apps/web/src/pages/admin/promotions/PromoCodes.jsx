import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ticket, Gift, Coins, Plus, Search, Pencil, Pause, Play, Trash2, List } from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import {
  Card,
  Button,
  Input,
  Select,
  Modal,
  Callout,
  StatCard,
  DataTable,
  useToast,
} from '../../../components/ui/index.js';
import {
  ActionModal,
  Pagination,
  useDebounced,
  toLagosInput,
  fromLagosInput,
  toKobo,
  fromKobo,
} from '../../../components/admin/kit.jsx';
import { api } from '../../../lib/api.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { formatLagos } from '../../../lib/wallet.js';
import { StateBadge, ScopePicker, promoValue, windowText } from './shared.jsx';

const STATES = [
  { value: '', label: 'Any state' },
  { value: 'active', label: 'Active' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'paused', label: 'Paused' },
  { value: 'expired', label: 'Expired' },
];

export default function PromoCodes() {
  const qc = useQueryClient();
  const toast = useToast();
  const [q, setQ] = useState('');
  const search = useDebounced(q.trim());
  const [state, setState] = useState('');
  const [editing, setEditing] = useState(null); // null | 'new' | promo
  const [action, setAction] = useState(null);
  const [usage, setUsage] = useState(null);
  const qs = new URLSearchParams(
    Object.entries({ q: search, state }).filter(([, v]) => v),
  ).toString();
  const list = useQuery({
    queryKey: ['admin', 'promo-codes', qs],
    queryFn: () => api(`/admin/promo-codes?${qs}`),
    placeholderData: (p) => p,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin', 'promo-codes'] });
  const s = list.data?.summary;

  const toggle = (p) =>
    setAction({
      title: p.isActive ? `Pause ${p.code}?` : `Resume ${p.code}?`,
      body: p.isActive
        ? 'Customers can’t use it while it’s paused. Orders already placed keep their discount.'
        : 'Customers can use it again straight away (within its dates and limits).',
      cta: p.isActive ? 'Pause code' : 'Resume code',
      run: () =>
        api(`/admin/promo-codes/${p.id}`, { method: 'PATCH', body: { isActive: !p.isActive } }),
      done: p.isActive ? 'Code paused' : 'Code resumed',
    });
  const remove = (p) =>
    setAction({
      title: `Delete ${p.code}?`,
      body: 'It has never been used, so nothing in reports depends on it.',
      cta: 'Delete',
      tone: 'danger',
      run: () => api(`/admin/promo-codes/${p.id}`, { method: 'DELETE' }),
      done: 'Code deleted',
    });

  const columns = [
    {
      key: 'code',
      header: 'Code',
      primary: true,
      render: (p) => (
        <span className="block min-w-0">
          <span className="block font-mono font-semibold tracking-wide">{p.code}</span>
          {p.description && (
            <span className="block truncate text-sm text-muted">{p.description}</span>
          )}
        </span>
      ),
    },
    {
      key: 'value',
      header: 'Discount',
      render: (p) => (
        <span className="text-sm">
          {promoValue(p)}
          {p.minAmount > 0 && (
            <span className="block text-xs text-muted">on {formatNaira(p.minAmount)}+</span>
          )}
        </span>
      ),
    },
    { key: 'scope', header: 'Applies to', render: (p) => p.scope.name, hideOnMobile: true },
    {
      key: 'usage',
      header: 'Used',
      align: 'right',
      render: (p) => (
        <span className="whitespace-nowrap tabular-nums">
          {p.redemptions.toLocaleString()}
          {p.usageLimit != null && ` / ${p.usageLimit.toLocaleString()}`}
          {p.discountTotal > 0 && (
            <span className="block text-xs text-muted">{formatNaira(p.discountTotal)}</span>
          )}
        </span>
      ),
    },
    {
      key: 'window',
      header: 'Dates',
      hideOnMobile: true,
      render: (p) => (
        <span className="whitespace-nowrap text-sm">{windowText(p.startsAt, p.endsAt)}</span>
      ),
    },
    { key: 'state', header: 'State', render: (p) => <StateBadge state={p.state} /> },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      render: (p) => (
        <span className="flex justify-end gap-1">
          <Button
            size="icon"
            variant="ghost"
            aria-label={`Who used ${p.code}`}
            onClick={() => setUsage(p)}
          >
            <List className="h-4 w-4" aria-hidden />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            aria-label={`Edit ${p.code}`}
            onClick={() => setEditing(p)}
          >
            <Pencil className="h-4 w-4" aria-hidden />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            aria-label={`${p.isActive ? 'Pause' : 'Resume'} ${p.code}`}
            onClick={() => toggle(p)}
          >
            {p.isActive ? (
              <Pause className="h-4 w-4" aria-hidden />
            ) : (
              <Play className="h-4 w-4" aria-hidden />
            )}
          </Button>
          {p.redemptions === 0 && (
            <Button
              size="icon"
              variant="ghost"
              aria-label={`Delete ${p.code}`}
              onClick={() => remove(p)}
            >
              <Trash2 className="h-4 w-4" aria-hidden />
            </Button>
          )}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <ul className="grid gap-4 sm:grid-cols-3">
        <li>
          <StatCard icon={Ticket} label="Live codes" value={s ? String(s.active) : '—'} />
        </li>
        <li>
          <StatCard
            icon={Gift}
            label="Times used"
            value={s ? s.redemptions.toLocaleString() : '—'}
            hint="Successful and pending orders"
          />
        </li>
        <li>
          <StatCard
            icon={Coins}
            label="Discount given"
            value={s ? formatNaira(s.discountTotal) : '—'}
            hint="Comes out of revenue"
          />
        </li>
      </ul>
      <Card padded={false} className="p-4">
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <Input
            className="min-w-[14rem] flex-1"
            label="Search"
            placeholder="Code or description"
            leftIcon={Search}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onClear={q ? () => setQ('') : undefined}
          />
          <Select
            className="w-44"
            label="State"
            options={STATES}
            value={state}
            onChange={(e) => setState(e.target.value)}
          />
          <Button leftIcon={Plus} onClick={() => setEditing('new')}>
            New code
          </Button>
        </div>
        {list.isError ? (
          <Callout tone="danger">{list.error.message}</Callout>
        ) : (
          <DataTable
            wide
            caption="Promo codes"
            loading={list.isLoading}
            rows={list.data?.items || []}
            columns={columns}
            empty={{
              icon: Ticket,
              title: search || state ? 'No codes match' : 'No promo codes yet',
              description: 'Create a code to give customers a discount at checkout.',
            }}
          />
        )}
      </Card>
      <PromoForm
        promo={editing === 'new' ? null : editing}
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        onSaved={(p, isNew) => {
          toast.success(isNew ? `${p.code} created` : `${p.code} saved`);
          refresh();
        }}
      />
      <Redemptions promo={usage} onClose={() => setUsage(null)} />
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
  code: '',
  description: '',
  valueType: 'percent',
  value: '',
  maxDiscount: '',
  minAmount: '',
  scope: { type: 'all' },
  usageLimit: '',
  perUserLimit: '1',
  firstPurchaseOnly: false,
  startsAt: '',
  endsAt: '',
};

function fromPromo(p) {
  if (!p) return blank;
  return {
    code: p.code,
    description: p.description || '',
    valueType: p.valueType,
    value: p.valueType === 'percent' ? String(p.value / 100) : fromKobo(p.value),
    maxDiscount: fromKobo(p.maxDiscount),
    minAmount: p.minAmount ? fromKobo(p.minAmount) : '',
    scope: p.scope.type === 'all' ? { type: 'all' } : { type: p.scope.type, id: p.scope.id },
    usageLimit: p.usageLimit == null ? '' : String(p.usageLimit),
    perUserLimit: String(p.perUserLimit),
    firstPurchaseOnly: p.firstPurchaseOnly,
    startsAt: toLagosInput(p.startsAt),
    endsAt: toLagosInput(p.endsAt),
  };
}

function PromoForm({ promo, open, onClose, onSaved }) {
  const [f, setF] = useState(blank);
  const [loadedFor, setLoadedFor] = useState(undefined);
  const key = open ? (promo?.id ?? 'new') : undefined;
  if (key !== loadedFor) {
    setLoadedFor(key);
    setF(fromPromo(promo));
  }
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e?.target ? e.target.value : e }));
  const locked = promo?.redemptions > 0;
  const submit = useSubmit(async () => {
    const body = {
      description: f.description.trim() || null,
      valueType: f.valueType,
      value: f.valueType === 'percent' ? Math.round(Number(f.value) * 100) : toKobo(f.value),
      maxDiscount: f.valueType === 'percent' ? toKobo(f.maxDiscount) : null,
      minAmount: toKobo(f.minAmount) || 0,
      scope: f.scope,
      usageLimit: f.usageLimit ? Number(f.usageLimit) : null,
      perUserLimit: Number(f.perUserLimit) || 1,
      firstPurchaseOnly: f.firstPurchaseOnly,
      startsAt: fromLagosInput(f.startsAt),
      endsAt: fromLagosInput(f.endsAt),
    };
    if (locked) {
      delete body.valueType;
      delete body.value;
    }
    const saved = promo
      ? await api(`/admin/promo-codes/${promo.id}`, { method: 'PATCH', body })
      : await api('/admin/promo-codes', { method: 'POST', body: { code: f.code, ...body } });
    onSaved(saved, !promo);
    onClose();
  });
  const fe = submit.fields;
  return (
    <Modal
      open={open}
      onClose={() => !submit.pending && onClose()}
      title={promo ? `Edit ${promo.code}` : 'New promo code'}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submit.pending}>
            Cancel
          </Button>
          <Button onClick={() => submit.run()} loading={submit.pending}>
            {promo ? 'Save changes' : 'Create code'}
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
            label="Code"
            required
            value={f.code}
            disabled={Boolean(promo)}
            onChange={(e) => set('code')(e.target.value.toUpperCase())}
            hint={promo ? 'Codes can’t be renamed.' : '3–30 letters, numbers or dashes'}
            error={fe.code}
            maxLength={30}
            className="font-mono"
          />
          <Input
            label="Description (staff only)"
            value={f.description}
            onChange={set('description')}
            error={fe.description}
            maxLength={255}
          />
        </div>
        {locked && (
          <Callout tone="info">
            This code has been used {promo.redemptions} times, so its value is locked. Pause it and
            create a new code to change the discount.
          </Callout>
        )}
        <div className="grid gap-4 sm:grid-cols-3">
          <Select
            label="Type"
            options={[
              { value: 'percent', label: 'Percentage off' },
              { value: 'flat', label: 'Fixed amount off' },
            ]}
            value={f.valueType}
            disabled={locked}
            onChange={set('valueType')}
          />
          <Input
            label={f.valueType === 'percent' ? 'Percent' : 'Amount (₦)'}
            type="number"
            inputMode="decimal"
            min="0"
            step="0.01"
            required
            disabled={locked}
            value={f.value}
            onChange={set('value')}
            error={fe.value}
          />
          {f.valueType === 'percent' && (
            <Input
              label="Cap per order (₦)"
              type="number"
              inputMode="decimal"
              min="0"
              value={f.maxDiscount}
              onChange={set('maxDiscount')}
              hint="Blank for no cap"
              error={fe.maxDiscount}
            />
          )}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <ScopePicker value={f.scope} onChange={set('scope')} error={fe.scope} />
          <Input
            label="Minimum order (₦)"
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
            label="Total uses"
            type="number"
            inputMode="numeric"
            min="1"
            value={f.usageLimit}
            onChange={set('usageLimit')}
            hint="Blank for unlimited"
            error={fe.usageLimit}
          />
          <Input
            label="Uses per customer"
            type="number"
            inputMode="numeric"
            min="1"
            value={f.perUserLimit}
            onChange={set('perUserLimit')}
            error={fe.perUserLimit}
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
        <label className="flex items-center gap-3 text-[15px]">
          <input
            type="checkbox"
            className="h-5 w-5 accent-[#FBBC04]"
            checked={f.firstPurchaseOnly}
            onChange={(e) => set('firstPurchaseOnly')(e.target.checked)}
          />
          First purchase only
        </label>
      </div>
    </Modal>
  );
}

function Redemptions({ promo, onClose }) {
  const [page, setPage] = useState(1);
  const list = useQuery({
    queryKey: ['admin', 'promo-codes', promo?.id, 'redemptions', page],
    queryFn: () => api(`/admin/promo-codes/${promo.id}/redemptions?page=${page}`),
    enabled: Boolean(promo),
  });
  return (
    <Modal
      open={Boolean(promo)}
      onClose={() => {
        setPage(1);
        onClose();
      }}
      title={promo ? `Who used ${promo.code}` : ''}
      size="lg"
    >
      {list.isError ? (
        <Callout tone="danger">{list.error.message}</Callout>
      ) : (
        <>
          <DataTable
            caption="Redemptions"
            rowKey="reference"
            loading={list.isLoading}
            rows={list.data?.items || []}
            empty={{ title: 'Not used yet', description: 'Orders with this code will show here.' }}
            columns={[
              {
                key: 'user',
                header: 'Customer',
                primary: true,
                render: (r) => (
                  <span className="block min-w-0">
                    <span className="block truncate font-medium">{r.user.name}</span>
                    <span className="block font-mono text-xs text-muted">{r.reference}</span>
                  </span>
                ),
              },
              {
                key: 'discount',
                header: 'Discount',
                align: 'right',
                render: (r) => (
                  <span className="tabular-nums">
                    {formatNaira(r.discount)}
                    <span className="block text-xs text-muted">of {formatNaira(r.total)}</span>
                  </span>
                ),
              },
              {
                key: 'status',
                header: 'Status',
                render: (r) => (r.status === 'applied' ? 'Applied' : 'Released (refunded)'),
              },
              { key: 'at', header: 'When', render: (r) => formatLagos(r.createdAt) },
            ]}
          />
          {list.data && (
            <Pagination
              page={page}
              pageSize={list.data.pageSize}
              total={list.data.total}
              onPage={setPage}
            />
          )}
        </>
      )}
    </Modal>
  );
}

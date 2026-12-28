import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Gift, Package, Pencil, Plus, Trash2 } from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import {
  Badge,
  Button,
  Callout,
  Card,
  DataTable,
  EmptyState,
  Input,
  Modal,
  Select,
  Skeleton,
  Toggle,
  useToast,
} from '../../../components/ui/index.js';
import {
  ActionModal,
  AdminPage,
  Pagination,
  Tabs,
  TextArea,
  fromKobo,
  toKobo,
  useDebounced,
} from '../../../components/admin/kit.jsx';
import { useCan, NoPermission } from '../../../components/admin/AdminGate.jsx';
import { useSearchParams } from 'react-router-dom';
import Vouchers from './Vouchers.jsx';
import { useCatalogue } from '../../../lib/purchases.js';
import { api } from '../../../lib/api.js';
import { readBase64 } from '../../../lib/readBase64.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { formatLagos } from '../../../lib/wallet.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';
import { claimStatus } from '../../app/GiftShop.jsx';

const KINDS = [
  { value: 'airtime', label: 'Airtime (sent through VTpass)' },
  { value: 'data', label: 'Data bundle (sent through VTpass)' },
  { value: 'physical', label: 'Physical product (we deliver it)' },
];
const KIND_LABEL = { airtime: 'Airtime', data: 'Data', physical: 'Collect at office' };

/**
 * Admin › Gift shop. Customers earn 1 point per successful purchase and claim gifts here;
 * every claim waits for staff. Airtime and data gifts are bought through VTpass on approval
 * (paid from the promotions account); physical gifts are collected at the office: mark them ready, then collected.
 */
export default function AdminGiftShop() {
  useDocumentMeta('Gift shop | Admin');
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const manage = can('giftshop.manage');
  const vouchers = can('vouchers.send') || can('vouchers.approve');
  const tabs = [manage && 'claims', manage && 'items', vouchers && 'vouchers'].filter(Boolean);
  const tab = tabs.includes(params.get('tab')) ? params.get('tab') : tabs[0];
  const setTab = (v) => setParams(v === tabs[0] ? {} : { tab: v }, { replace: true });
  const counts = useQuery({
    queryKey: ['admin', 'gift-claims', 'open', '', 1],
    queryFn: () => api('/admin/gift-shop/redemptions?status=open'),
    enabled: manage,
  });
  if (!tabs.length) return <NoPermission />;
  const c = counts.data?.counts || {};
  const open = (c.pending || 0) + (c.processing || 0) + (c.shipped || 0);
  return (
    <AdminPage
      title="Gift shop"
      description="Customers earn 1 point for every successful purchase and swap points for gifts. You approve every claim: airtime and data are then sent through VTpass, paid from the promotions account; physical gifts are collected at the office. Declining a claim gives the points back."
    >
      <Tabs
        label="Gift shop"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'claims', label: 'Claims', count: counts.data ? open : null },
          { value: 'items', label: 'Gifts' },
          { value: 'vouchers', label: 'Vouchers' },
        ].filter((t) => tabs.includes(t.value))}
      />
      {tab === 'claims' ? <Claims /> : tab === 'items' ? <Items /> : <Vouchers />}
    </AdminPage>
  );
}

// ── Claims ───────────────────────────────────────────────────────────────────

function Claims() {
  const qc = useQueryClient();
  const toast = useToast();
  const [status, setStatus] = useState('open');
  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const [page, setPage] = useState(1);
  const [action, setAction] = useState(null);
  const list = useQuery({
    queryKey: ['admin', 'gift-claims', status, q, page],
    queryFn: () =>
      api(
        `/admin/gift-shop/redemptions?${new URLSearchParams({ status, page: String(page), ...(q && { q }) })}`,
      ),
    placeholderData: (p) => p,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin', 'gift-claims'] });
  const d = list.data;
  const post = (r, path, body) =>
    api(`/admin/gift-shop/redemptions/${r.reference}/${path}`, { method: 'POST', body });

  const details = (r) => (
    <div className="space-y-1 rounded-input bg-surface-2 p-3 text-sm">
      <p>
        <span className="text-muted">Customer:</span> {r.customer.name} ({r.customer.email})
      </p>
      <p>
        <span className="text-muted">Phone:</span> {r.phone}
      </p>
      {r.kind === 'physical' && (
        <p>
          <span className="text-muted">Collection:</span> at the office. Check the reference{' '}
          {r.reference} before handing it over.
        </p>
      )}
    </div>
  );

  const actions = (r) => {
    const out = [];
    if (r.status === 'pending' && r.kind !== 'physical')
      out.push(
        <Button
          key="send"
          size="sm"
          onClick={() =>
            setAction({
              title: `Send ${r.item}?`,
              body: `It is bought through VTpass now and sent to ${r.phone}, paid from the promotions account.`,
              cta: 'Approve and send',
              details: details(r),
              run: () => post(r, 'send'),
              done: (out2) =>
                out2.status === 'delivered'
                  ? 'Gift sent'
                  : out2.status === 'failed'
                    ? 'VTpass couldn’t deliver it; the value went to the customer’s wallet'
                    : 'Sent; waiting for VTpass to confirm',
            })
          }
        >
          Approve & send
        </Button>,
      );
    if (r.kind === 'physical' && r.status === 'pending')
      out.push(
        <Button
          key="ship"
          size="sm"
          onClick={() =>
            setAction({
              title: `Is ${r.item} ready to collect?`,
              body: 'The customer is told to collect it at the office, with the address and opening hours from Settings.',
              cta: 'Ready to collect',
              reason: 'optional',
              reasonLabel: 'Note for the customer (optional)',
              reasonHint: 'For example who to ask for at the front desk.',
              details: details(r),
              run: (note) => post(r, 'progress', { status: 'shipped', note }),
              done: () => 'Customer told to collect it',
            })
          }
        >
          Ready to collect
        </Button>,
      );
    if (r.kind === 'physical' && ['pending', 'shipped'].includes(r.status))
      out.push(
        <Button
          key="deliver"
          size="sm"
          variant={r.status === 'shipped' ? 'primary' : 'secondary'}
          onClick={() =>
            setAction({
              title: `Has ${r.customer.name} collected ${r.item}?`,
              body: 'Only once it has been handed over.',
              cta: 'Mark collected',
              details: details(r),
              run: () => post(r, 'progress', { status: 'delivered' }),
              done: () => 'Marked collected',
            })
          }
        >
          Mark collected
        </Button>,
      );
    if (['pending', 'shipped'].includes(r.status))
      out.push(
        <Button
          key="reject"
          size="sm"
          variant="ghost"
          onClick={() =>
            setAction({
              title: `Decline ${r.item}?`,
              body: `${r.points} points go back to ${r.customer.name}.`,
              cta: 'Decline',
              tone: 'danger',
              reason: 'required',
              reasonLabel: 'Reason (the customer sees this)',
              details: details(r),
              run: (note) => post(r, 'reject', { note }),
              done: () => 'Claim declined; points returned',
            })
          }
        >
          Decline
        </Button>,
      );
    return out;
  };

  const columns = [
    {
      key: 'item',
      header: 'Gift',
      primary: true,
      render: (r) => (
        <div className="min-w-0">
          <p className="truncate font-medium">{r.item}</p>
          <p className="truncate text-xs text-muted">
            {KIND_LABEL[r.kind]} · {r.points} pts · {r.reference}
          </p>
        </div>
      ),
    },
    {
      key: 'customer',
      header: 'Customer',
      render: (r) => (
        <div className="min-w-0 text-sm">
          <p className="truncate">{r.customer.name}</p>
          <p className="truncate text-xs text-muted">{r.phone}</p>
        </div>
      ),
    },
    {
      key: 'when',
      header: 'Claimed',
      hideOnMobile: true,
      render: (r) => <span className="text-sm text-muted">{formatLagos(r.createdAt)}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <Badge tone={claimStatus(r).tone}>{claimStatus(r).label}</Badge>,
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      render: (r) => <div className="flex flex-wrap gap-2">{actions(r)}</div>,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label="Status"
          options={[
            { value: 'open', label: 'Needs action' },
            { value: 'pending', label: 'Waiting for approval' },
            { value: 'processing', label: 'Sending' },
            { value: 'shipped', label: 'Ready to collect' },
            { value: 'delivered', label: 'Delivered or collected' },
            { value: 'rejected', label: 'Declined' },
            { value: 'failed', label: 'Not delivered' },
            { value: 'all', label: 'All' },
          ]}
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        />
        <Input
          label="Search"
          placeholder="Customer, email, gift or reference"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
      </div>
      {list.isError && <Callout tone="danger">{list.error.message}</Callout>}
      <Card padded={false} className="p-4">
        <DataTable
          caption="Gift claims"
          columns={columns}
          rows={(d?.items || []).map((r) => ({ ...r, id: r.reference }))}
          loading={list.isPending}
          empty={{
            icon: Gift,
            title: status === 'open' ? 'Nothing to do' : 'No claims',
            description: 'Customers’ gift claims appear here.',
          }}
        />
        {d && <Pagination page={page} pageSize={d.pageSize} total={d.total} onPage={setPage} />}
      </Card>
      <ActionModal
        action={action}
        onClose={() => setAction(null)}
        onDone={(out, a) => {
          refresh();
          toast.success(a.done(out));
        }}
      />
    </div>
  );
}

// ── Items ────────────────────────────────────────────────────────────────────

const EMPTY = {
  name: '',
  description: '',
  kind: 'airtime',
  points: '',
  serviceCode: '',
  variationCode: '',
  amount: '',
  stock: '',
  isActive: true,
};

function ItemForm({ item, onClose, onSaved }) {
  const [f, setF] = useState(EMPTY);
  const [file, setFile] = useState(null);
  const cat = useCatalogue();
  useEffect(() => {
    if (!item) return;
    setFile(null);
    setF(
      item === 'new'
        ? EMPTY
        : {
            ...EMPTY,
            ...item,
            description: item.description || '',
            serviceCode: item.serviceCode || '',
            variationCode: item.variationCode || '',
            amount: fromKobo(item.amount),
            stock: item.stock == null ? '' : String(item.stock),
            points: String(item.points),
          },
    );
  }, [item]);
  const services = useMemo(() => {
    const slug = f.kind === 'data' ? 'data' : 'airtime';
    return cat.data?.categories.find((c) => c.slug === slug)?.services || [];
  }, [cat.data, f.kind]);
  const plans = services.find((s) => s.code === f.serviceCode)?.variations || [];
  const save = useSubmit(async () => {
    const body = {
      name: f.name,
      description: f.description,
      kind: f.kind,
      points: f.points,
      isActive: f.isActive,
      serviceCode: f.kind === 'physical' ? '' : f.serviceCode,
      variationCode: f.kind === 'data' ? f.variationCode : '',
      amount: f.kind === 'airtime' ? toKobo(f.amount) : null,
      stock: f.kind === 'physical' && f.stock !== '' ? Number(f.stock) : null,
    };
    if (file) body.image = await readBase64(file);
    const out =
      item === 'new'
        ? await api('/admin/gift-shop/items', { method: 'POST', body })
        : await api(`/admin/gift-shop/items/${item.id}`, { method: 'PUT', body });
    onSaved(out);
    onClose();
  });
  const err = save.fields;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal
      open={Boolean(item)}
      onClose={() => !save.pending && onClose()}
      title={item === 'new' ? 'Add a gift' : 'Edit gift'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.pending}>
            Cancel
          </Button>
          <Button loading={save.pending} onClick={() => save.run()}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {save.error && !Object.keys(err).length && (
          <Callout tone="danger">{save.error.message}</Callout>
        )}
        <Select
          label="Type of gift"
          options={KINDS}
          value={f.kind}
          onChange={(e) => setF({ ...f, kind: e.target.value, serviceCode: '', variationCode: '' })}
        />
        <Input
          label="Name"
          required
          maxLength={120}
          placeholder={
            f.kind === 'physical'
              ? 'Power bank 10,000mAh'
              : f.kind === 'data'
                ? 'MTN 1GB'
                : '₦500 airtime'
          }
          value={f.name}
          error={err.name}
          onChange={set('name')}
        />
        <TextArea
          label="Description (optional)"
          maxLength={500}
          value={f.description}
          error={err.description}
          onChange={set('description')}
        />
        <Input
          label="Points needed"
          required
          type="number"
          min={1}
          value={f.points}
          error={err.points}
          hint="1 successful purchase = 1 point."
          onChange={set('points')}
        />
        {f.kind !== 'physical' && (
          <Select
            label="Network"
            required
            placeholder="Choose a network"
            options={services.map((s) => ({ value: s.code, label: s.shortName }))}
            value={f.serviceCode}
            error={err.serviceCode}
            onChange={(e) => setF({ ...f, serviceCode: e.target.value, variationCode: '' })}
          />
        )}
        {f.kind === 'airtime' && (
          <Input
            label="Airtime amount (₦)"
            required
            type="number"
            min={50}
            value={f.amount}
            error={err.amount}
            onChange={set('amount')}
          />
        )}
        {f.kind === 'data' && (
          <Select
            label="Data plan"
            required
            placeholder={f.serviceCode ? 'Choose a plan' : 'Choose a network first'}
            options={plans.map((v) => ({
              value: v.code,
              label: v.price != null ? `${v.name} (${formatNaira(v.price)})` : v.name,
            }))}
            value={f.variationCode}
            error={err.variationCode}
            onChange={set('variationCode')}
          />
        )}
        {f.kind === 'physical' && (
          <Input
            label="Stock (optional)"
            type="number"
            min={0}
            value={f.stock}
            error={err.stock}
            hint="Leave empty for no limit. Each claim takes one; a declined claim puts it back."
            onChange={set('stock')}
          />
        )}
        <div className="space-y-2">
          <label className="block text-[15px] font-medium" htmlFor="gift-image">
            Picture (optional)
          </label>
          <input
            id="gift-image"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="block text-sm"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
          />
          <p className="text-sm text-muted">PNG, JPG or WebP, up to 2 MB.</p>
          {err.image && <p className="text-sm text-danger">{err.image}</p>}
        </div>
        <div className="flex items-center justify-between gap-4">
          <p className="text-[15px] font-medium">Show in the gift shop</p>
          <Toggle
            label="Show in the gift shop"
            checked={f.isActive}
            onChange={(v) => setF({ ...f, isActive: v })}
          />
        </div>
      </div>
    </Modal>
  );
}

function Items() {
  const qc = useQueryClient();
  const toast = useToast();
  const key = ['admin', 'gift-items'];
  const q = useQuery({ queryKey: key, queryFn: () => api('/admin/gift-shop/items') });
  const [editing, setEditing] = useState(null);
  const [action, setAction] = useState(null);
  const items = q.data?.items || [];
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-[15px] text-muted">
          What customers can claim, cheapest first. Switch a gift off to hide it without losing its
          history.
        </p>
        <Button leftIcon={Plus} onClick={() => setEditing('new')}>
          Add a gift
        </Button>
      </div>
      {q.isError && <Callout tone="danger">{q.error.message}</Callout>}
      {!q.data ? (
        <Skeleton className="h-64" />
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            icon={Package}
            title="No gifts yet"
            description="Add airtime, data or a product such as a power bank. Customers see it in their gift shop straight away."
          />
        </Card>
      ) : (
        <Card padded={false}>
          <ul className="divide-y divide-line" aria-label="Gifts">
            {items.map((g) => (
              <li key={g.id} className="flex flex-wrap items-center gap-4 p-4 sm:flex-nowrap">
                <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-input bg-surface-2">
                  {g.image ? (
                    <img src={g.image} alt="" className="h-full w-full object-contain" />
                  ) : (
                    <Gift className="h-6 w-6 text-primary" aria-hidden />
                  )}
                </div>
                <div className="min-w-0 flex-1 basis-48">
                  <p className="font-medium [overflow-wrap:anywhere]">{g.name}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
                    <span className="font-semibold text-white">{g.points} pts</span>
                    <Badge tone="neutral">{KIND_LABEL[g.kind]}</Badge>
                    {g.kind === 'airtime' && <span>{formatNaira(g.amount)}</span>}
                    {g.kind === 'physical' && (
                      <span>{g.stock == null ? 'No stock limit' : `${g.stock} in stock`}</span>
                    )}
                    {g.isActive ? (
                      <Badge tone="success">Showing</Badge>
                    ) : (
                      <Badge tone="neutral">Hidden</Badge>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Edit ${g.name}`}
                    onClick={() => setEditing(g)}
                  >
                    <Pencil className="h-4 w-4" aria-hidden />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Delete ${g.name}`}
                    onClick={() =>
                      setAction({
                        title: 'Delete this gift?',
                        body: `${g.name}. A gift customers have already claimed can’t be deleted; switch it off instead.`,
                        cta: 'Delete',
                        tone: 'danger',
                        run: () => api(`/admin/gift-shop/items/${g.id}`, { method: 'DELETE' }),
                      })
                    }
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <ItemForm
        item={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          refresh();
          toast.success('Gift saved');
        }}
      />
      <ActionModal
        action={action}
        onClose={() => setAction(null)}
        onDone={() => {
          refresh();
          toast.success('Gift deleted');
        }}
      />
    </div>
  );
}

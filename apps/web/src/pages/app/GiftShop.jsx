import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Gift, MapPin, Smartphone, Ticket } from 'lucide-react';
import {
  Badge,
  Button,
  Callout,
  Card,
  EmptyState,
  Input,
  Modal,
  Skeleton,
  useToast,
} from '../../components/ui/index.js';
import { GiftGrid, pts } from '../../components/app/GiftGrid.jsx';
import { useAuth } from '../../lib/auth.jsx';
import { api } from '../../lib/api.js';
import { useSubmit } from '../../lib/useSubmit.js';
import { formatLagos } from '../../lib/wallet.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';
import { formatDay } from '../../lib/careers.js';

const CLAIM_STATUS = {
  pending: { label: 'Waiting for approval', tone: 'warning' },
  processing: { label: 'Sending', tone: 'info' },
  shipped: { label: 'Ready to collect', tone: 'info' },
  delivered: { label: 'Delivered', tone: 'success' },
  rejected: { label: 'Declined, points returned', tone: 'neutral' },
  failed: { label: 'Not delivered, value in wallet', tone: 'danger' },
};

/** A claim's status label; physical gifts are collected, not delivered. */
export function claimStatus(r) {
  if (r.kind === 'physical' && r.status === 'delivered')
    return { label: 'Collected', tone: 'success' };
  return CLAIM_STATUS[r.status];
}

/** Where physical gifts are collected. */
export function Pickup({ pickup }) {
  if (!pickup?.address) return null;
  return (
    <p className="flex items-start gap-2 text-sm text-muted" data-testid="gift-pickup">
      <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
      <span>
        Gifts like power banks are collected at our office: {pickup.address}
        {pickup.hours ? ` (${pickup.hours})` : ''}. Bring your claim reference.
      </span>
    </p>
  );
}

/** Vouchers our team sent: claiming one adds its points to the customer's gift points. */
function MyVouchers({ vouchers }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const claim = async (v) => {
    setBusy(v.id);
    setError(null);
    try {
      const out = await api(`/gift-shop/vouchers/${v.id}/claim`, { method: 'POST' });
      qc.setQueryData(['gift-shop'], out.shop);
      toast.success(`${pts(out.points)} added`);
    } catch (err) {
      setError(err.message);
      qc.invalidateQueries({ queryKey: ['gift-shop'] });
    } finally {
      setBusy(null);
    }
  };
  return (
    <section aria-labelledby="vouchers-h" className="space-y-3">
      <h2 id="vouchers-h" className="font-heading text-xl font-semibold">
        Vouchers for you
      </h2>
      {error && <Callout tone="danger">{error}</Callout>}
      <ul className="grid gap-3 sm:grid-cols-2">
        {vouchers.map((v) => (
          <li key={v.id}>
            <Card className="flex h-full items-start gap-3">
              <Ticket className="mt-1 h-6 w-6 shrink-0 text-primary" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="font-semibold [overflow-wrap:anywhere]">{v.title}</p>
                {v.message && (
                  <p className="mt-1 text-sm text-muted [overflow-wrap:anywhere]">{v.message}</p>
                )}
                <p className="mt-1 text-sm text-muted">Claim by {formatDay(v.claimBy)}</p>
                <Button
                  className="mt-3"
                  size="sm"
                  loading={busy === v.id}
                  disabled={Boolean(busy)}
                  onClick={() => claim(v)}
                >
                  Claim {pts(v.points)}
                </Button>
              </div>
            </Card>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Gift shop: every successful purchase earns 1 point; customers spend points on airtime,
 * data or physical gifts. Each claim is approved by our team before it's sent.
 */
export default function GiftShop() {
  useDocumentMeta('Gift shop | The Nine Energy');
  const q = useQuery({
    queryKey: ['gift-shop'],
    queryFn: ({ signal }) => api('/gift-shop', { signal }),
  });
  const [chosen, setChosen] = useState(null);
  if (q.isPending) return <Skeleton className="mx-auto h-96 max-w-5xl" />;
  if (q.isError) return <Callout tone="danger">{q.error.message}</Callout>;
  const d = q.data;
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="font-heading text-3xl font-bold">Gift shop</h1>
        <p className="mt-1 text-muted">
          Every successful purchase earns you 1 point. Swap your points for gifts.
        </p>
      </div>
      {!d.enabled ? (
        <Callout tone="info">The gift shop is closed right now. Your points are safe.</Callout>
      ) : null}
      <Card className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm text-muted">Your points</p>
          <p className="font-heading text-4xl font-bold tabular-nums" data-testid="gift-points">
            {d.balance.toLocaleString()}
          </p>
        </div>
        <p className="max-w-sm text-sm text-muted">
          {d.purchasesCounted.toLocaleString()} purchase{d.purchasesCounted === 1 ? '' : 's'}{' '}
          counted so far. Points come from airtime, data, electricity, TV and exam PIN purchases
          made on the website or in the app.
        </p>
      </Card>

      {d.enabled && d.vouchers?.length > 0 && <MyVouchers vouchers={d.vouchers} />}

      {d.enabled && (
        <section aria-labelledby="gifts-h" className="space-y-3">
          <h2 id="gifts-h" className="font-heading text-xl font-semibold">
            Gifts
          </h2>
          <Pickup pickup={d.pickup} />
          {d.items.length === 0 ? (
            <Card>
              <EmptyState
                icon={Gift}
                title="No gifts yet"
                description="Keep buying to collect points; gifts are added here soon."
              />
            </Card>
          ) : (
            <GiftGrid items={d.items} balance={d.balance} onClaim={setChosen} />
          )}
        </section>
      )}

      <section aria-labelledby="claims-h" className="space-y-3">
        <h2 id="claims-h" className="font-heading text-xl font-semibold">
          Your gift claims
        </h2>
        {d.redemptions.length === 0 ? (
          <p className="text-muted">You haven’t claimed a gift yet.</p>
        ) : (
          <Card padded={false}>
            <ul className="divide-y divide-line">
              {d.redemptions.map((r) => (
                <li key={r.reference} className="flex flex-wrap items-center gap-3 p-4">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{r.item}</p>
                    <p className="text-sm text-muted">
                      {pts(r.points)} · {formatLagos(r.createdAt)} · {r.reference}
                    </p>
                    {r.note && r.status !== 'pending' && (
                      <p className="mt-1 text-sm text-muted">{r.note}</p>
                    )}
                  </div>
                  <Badge tone={claimStatus(r).tone}>{claimStatus(r).label}</Badge>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>
      <ClaimModal gift={chosen} pickup={d.pickup} onClose={() => setChosen(null)} />
    </div>
  );
}

function ClaimModal({ gift, pickup, onClose }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [phone, setPhone] = useState(null);
  const physical = gift?.kind === 'physical';
  const defaultPhone = user?.phone ? `0${String(user.phone).slice(-10)}` : '';
  const claim = useSubmit(async () => {
    await api('/gift-shop/redeem', {
      method: 'POST',
      body: { item: gift.id, phone: phone ?? defaultPhone },
    });
    await qc.invalidateQueries({ queryKey: ['gift-shop'] });
    toast.success(
      physical
        ? 'Gift claimed. We’ll tell you when it’s ready to collect.'
        : 'Gift claimed. We’ll let you know when it’s on its way.',
    );
    setPhone(null);
    onClose();
  });
  const err = claim.fields;
  return (
    <Modal
      open={Boolean(gift)}
      onClose={() => !claim.pending && onClose()}
      title={gift ? `Claim ${gift.name}` : ''}
      description={
        gift
          ? `${pts(gift.points)} leave your balance now. If we can’t fulfil the gift, they come back.`
          : ''
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={claim.pending}>
            Cancel
          </Button>
          <Button loading={claim.pending} onClick={() => claim.run()}>
            Claim gift
          </Button>
        </>
      }
    >
      {gift && (
        <div className="space-y-4">
          {claim.error && !Object.keys(err).length && (
            <Callout tone="danger">{claim.error.message}</Callout>
          )}
          {physical && (
            <Callout tone="info" title="Collect it at our office">
              {pickup?.address
                ? `${pickup.address}${pickup.hours ? ` (${pickup.hours})` : ''}. `
                : ''}
              We’ll tell you when it’s ready. Bring your claim reference.
            </Callout>
          )}
          <Input
            label={physical ? 'Phone number we can reach you on' : 'Phone number to receive it'}
            leftIcon={Smartphone}
            inputMode="tel"
            required
            value={phone ?? defaultPhone}
            error={err.phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </div>
      )}
    </Modal>
  );
}

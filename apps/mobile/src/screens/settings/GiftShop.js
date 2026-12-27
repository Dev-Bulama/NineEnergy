import { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { NIGERIAN_STATES } from '@nine/shared';
import { Gift, Package, Phone, Wifi } from '../../components/icons';
import { Button, Callout, Card, Input, Loading, Screen, T } from '../../components/ui';
import Select from '../../components/Select';
import Sheet from '../../components/Sheet';
import { api } from '../../api/client';
import { API_URL } from '../../config';
import { useAuth } from '../../auth/AuthProvider';
import { shortDate } from '../../lib/format';
import { useSubmit } from '../../lib/useSubmit';
import { SPACE, useTheme } from '../../theme';

const KIND = {
  airtime: { label: 'Airtime', icon: Phone },
  data: { label: 'Data', icon: Wifi },
  physical: { label: 'Delivered to you', icon: Package },
};
const STATUS = {
  pending: 'Waiting for approval',
  processing: 'Sending',
  shipped: 'Shipped',
  delivered: 'Delivered',
  rejected: 'Declined, points returned',
  failed: 'Not delivered, value in wallet',
};
/** "2027-01-31" → "31 Jan 2027" (a date with no time). */
const dayOf = (ymd) =>
  new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-NG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
const pts = (n) => `${n.toLocaleString()} point${n === 1 ? '' : 's'}`;

/** Gift shop: 1 point per successful purchase; swap points for airtime, data or products. */
export default function GiftShop() {
  const q = useQuery({ queryKey: ['gift-shop'], queryFn: () => api('/gift-shop') });
  const [chosen, setChosen] = useState(null);
  const [claimed, setClaimed] = useState(null);
  if (q.isPending) return <Loading />;
  const d = q.data;
  return (
    <Screen edges={['left', 'right']} refreshing={q.isRefetching} onRefresh={q.refetch}>
      <T variant="title">Gift shop</T>
      <T variant="muted" style={{ marginBottom: SPACE(5) }}>
        Every successful purchase earns you 1 point. Swap your points for gifts.
      </T>
      {q.isError ? (
        <Callout tone="danger">{q.error.message}</Callout>
      ) : (
        <>
          {!d.enabled && (
            <Callout tone="info">The gift shop is closed right now. Your points are safe.</Callout>
          )}
          <Card style={{ alignItems: 'center' }}>
            <T variant="muted">Your points</T>
            <T variant="title" testID="gift-points">
              {String(d.balance)}
            </T>
            <T variant="muted" style={{ textAlign: 'center' }}>
              {`${d.purchasesCounted} purchase${d.purchasesCounted === 1 ? '' : 's'} counted so far`}
            </T>
          </Card>
          {claimed ? <Callout tone="success">{claimed}</Callout> : null}
          {d.enabled && d.vouchers?.length > 0 && (
            <Vouchers vouchers={d.vouchers} onClaimed={setClaimed} />
          )}
          {d.enabled && (
            <>
              <T variant="heading" style={styles.h}>
                Gifts
              </T>
              {d.items.length === 0 ? (
                <T variant="muted">Keep buying to collect points; gifts are added here soon.</T>
              ) : (
                d.items.map((g) => (
                  <GiftCard key={g.id} g={g} balance={d.balance} onClaim={() => setChosen(g)} />
                ))
              )}
            </>
          )}
          <T variant="heading" style={styles.h}>
            Your gift claims
          </T>
          {d.redemptions.length === 0 ? (
            <T variant="muted">You haven’t claimed a gift yet.</T>
          ) : (
            d.redemptions.map((r) => (
              <Card key={r.reference}>
                <T style={{ fontWeight: '600' }}>{r.item}</T>
                <T variant="muted">{`${pts(r.points)} · ${shortDate(r.createdAt)}`}</T>
                <T testID={`claim-status-${r.reference}`}>{STATUS[r.status]}</T>
                {r.note && r.status !== 'pending' ? <T variant="muted">{r.note}</T> : null}
              </Card>
            ))
          )}
        </>
      )}
      <ClaimSheet gift={chosen} onClose={() => setChosen(null)} />
    </Screen>
  );
}

/** Vouchers our team sent: claiming one adds its points to the customer's gift points. */
function Vouchers({ vouchers, onClaimed }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const claim = async (v) => {
    setBusy(v.id);
    setError(null);
    try {
      const out = await api(`/gift-shop/vouchers/${v.id}/claim`, { method: 'POST' });
      qc.setQueryData(['gift-shop'], out.shop);
      onClaimed(`${pts(out.points)} added to your points`);
    } catch (err) {
      setError(err.message);
      qc.invalidateQueries({ queryKey: ['gift-shop'] });
    } finally {
      setBusy(null);
    }
  };
  return (
    <>
      <T variant="heading" style={styles.h}>
        Vouchers for you
      </T>
      {error ? <Callout tone="danger">{error}</Callout> : null}
      {vouchers.map((v) => (
        <Card key={v.id}>
          <T style={{ fontWeight: '600' }}>{v.title}</T>
          {v.message ? <T variant="muted">{v.message}</T> : null}
          <T variant="muted">{`Claim by ${dayOf(v.claimBy)}`}</T>
          <Button
            title={`Claim ${pts(v.points)}`}
            loading={busy === v.id}
            disabled={Boolean(busy)}
            onPress={() => claim(v)}
            style={{ marginTop: SPACE(2) }}
            testID={`voucher-claim-${v.id}`}
          />
        </Card>
      ))}
    </>
  );
}

function GiftCard({ g, balance, onClaim }) {
  const { colors } = useTheme();
  const K = KIND[g.kind];
  const short = Math.max(0, g.points - balance);
  return (
    <Card style={styles.gift}>
      <View style={[styles.thumb, { backgroundColor: colors.surface2 || colors.border }]}>
        {g.image ? (
          <Image source={{ uri: `${API_URL}${g.image}` }} style={styles.img} resizeMode="contain" />
        ) : (
          <K.icon size={28} color={colors.primary} />
        )}
      </View>
      <View style={{ flex: 1 }}>
        <T style={{ fontWeight: '600' }}>{g.name}</T>
        {g.description ? <T variant="muted">{g.description}</T> : null}
        <T variant="muted">{`${K.label} · ${pts(g.points)}${g.inStock ? '' : ' · Out of stock'}`}</T>
        <Button
          title={short > 0 ? `${short} more needed` : 'Claim'}
          variant={short > 0 ? 'secondary' : 'primary'}
          disabled={short > 0 || !g.inStock}
          onPress={onClaim}
          style={{ marginTop: SPACE(2) }}
          testID={`gift-claim-${g.id}`}
        />
      </View>
    </Card>
  );
}

function ClaimSheet({ gift, onClose }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [f, setF] = useState({});
  const physical = gift?.kind === 'physical';
  const defaults = {
    phone: user?.phone ? `0${String(user.phone).slice(-10)}` : '',
    recipientName: user ? `${user.firstName} ${user.lastName}` : '',
    address: '',
    state: '',
  };
  const val = (k) => f[k] ?? defaults[k];
  const claim = useSubmit(async () => {
    const body = { item: gift.id, phone: val('phone') };
    if (physical)
      Object.assign(body, {
        recipientName: val('recipientName'),
        address: val('address'),
        state: val('state'),
      });
    await api('/gift-shop/redeem', { method: 'POST', body });
    await qc.invalidateQueries({ queryKey: ['gift-shop'] });
    setF({});
    onClose();
  });
  const set = (k) => (v) => {
    setF({ ...f, [k]: v });
    claim.clearField(k);
  };
  return (
    <Sheet
      open={Boolean(gift)}
      onClose={onClose}
      dismissible={!claim.pending}
      title={gift ? `Claim ${gift.name}` : ''}
      subtitle={
        gift
          ? `${pts(gift.points)} leave your balance now. If we can’t fulfil it, they come back.`
          : ''
      }
      testID="gift-claim-sheet"
    >
      {claim.message && <Callout tone="danger">{claim.message}</Callout>}
      <Input
        label={physical ? 'Phone number for delivery' : 'Phone number to receive it'}
        keyboardType="phone-pad"
        value={val('phone')}
        onChangeText={set('phone')}
        error={claim.fields.phone}
        testID="gift-phone"
      />
      {physical && (
        <>
          <Input
            label="Who receives it"
            value={val('recipientName')}
            onChangeText={set('recipientName')}
            error={claim.fields.recipientName}
          />
          <Input
            label="Delivery address"
            multiline
            value={val('address')}
            onChangeText={set('address')}
            error={claim.fields.address}
            testID="gift-address"
          />
          <Select
            label="State"
            placeholder="Choose a state"
            options={NIGERIAN_STATES.map((s) => ({ value: s, label: s }))}
            value={val('state')}
            onChange={set('state')}
            error={claim.fields.state}
            testID="gift-state"
          />
        </>
      )}
      <Button
        title="Claim gift"
        icon={Gift}
        loading={claim.pending}
        onPress={() => claim.run()}
        testID="gift-claim-submit"
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  h: { marginTop: SPACE(6), marginBottom: SPACE(3) },
  gift: { flexDirection: 'row', gap: SPACE(3), alignItems: 'flex-start' },
  thumb: {
    width: 64,
    height: 64,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  img: { width: 64, height: 64 },
});

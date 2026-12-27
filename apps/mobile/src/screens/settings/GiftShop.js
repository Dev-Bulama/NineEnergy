import { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Gift, Package, Phone, Wifi } from '../../components/icons';
import { Button, Callout, Card, Input, Loading, Screen, T } from '../../components/ui';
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
  physical: { label: 'Collect at our office', icon: Package },
};
const STATUS = {
  pending: 'Waiting for approval',
  processing: 'Sending',
  shipped: 'Ready to collect',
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
              ) : d.pickup?.address ? (
                <T variant="muted" testID="gift-pickup" style={{ marginBottom: SPACE(3) }}>
                  {`Gifts like power banks are collected at our office: ${d.pickup.address}${d.pickup.hours ? ` (${d.pickup.hours})` : ''}. Bring your claim reference.`}
                </T>
              ) : null}
              {d.items.map((g) => (
                <GiftCard key={g.id} g={g} balance={d.balance} onClaim={() => setChosen(g)} />
              ))}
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
                <T testID={`claim-status-${r.reference}`}>
                  {r.kind === 'physical' && r.status === 'delivered'
                    ? 'Collected'
                    : STATUS[r.status]}
                </T>
                {r.note && r.status !== 'pending' ? <T variant="muted">{r.note}</T> : null}
              </Card>
            ))
          )}
        </>
      )}
      <ClaimSheet gift={chosen} pickup={d?.pickup} onClose={() => setChosen(null)} />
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
  const progress = Math.min(1, balance / g.points);
  return (
    <Card style={styles.gift}>
      <View style={[styles.picture, { backgroundColor: colors.surface2 || colors.border }]}>
        {g.image ? (
          <Image source={{ uri: `${API_URL}${g.image}` }} style={styles.img} resizeMode="contain" />
        ) : (
          <K.icon size={64} color={colors.primary} />
        )}
        <View style={styles.pill}>
          <T style={{ color: '#FFC300', fontWeight: '700' }}>{pts(g.points)}</T>
        </View>
      </View>
      <View style={{ padding: SPACE(4) }}>
        <T variant="heading">{g.name}</T>
        {g.description ? <T variant="muted">{g.description}</T> : null}
        <T variant="small">{`${K.label}${g.inStock ? '' : ' · Out of stock'}`}</T>
        <View style={[styles.bar, { backgroundColor: colors.border }]}>
          <View
            style={[
              styles.fill,
              { width: `${Math.round(progress * 100)}%`, backgroundColor: colors.primary },
            ]}
          />
        </View>
        <T variant="small">{short > 0 ? `${pts(short)} to go` : 'You have enough points'}</T>
        <Button
          title={short > 0 ? `${short} more needed` : 'Claim'}
          variant={short > 0 ? 'secondary' : 'primary'}
          disabled={short > 0 || !g.inStock}
          onPress={onClaim}
          style={{ marginTop: SPACE(3) }}
          testID={`gift-claim-${g.id}`}
        />
      </View>
    </Card>
  );
}

function ClaimSheet({ gift, pickup, onClose }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [phone, setPhone] = useState(null);
  const physical = gift?.kind === 'physical';
  const defaultPhone = user?.phone ? `0${String(user.phone).slice(-10)}` : '';
  const claim = useSubmit(async () => {
    await api('/gift-shop/redeem', {
      method: 'POST',
      body: { item: gift.id, phone: phone ?? defaultPhone },
    });
    await qc.invalidateQueries({ queryKey: ['gift-shop'] });
    setPhone(null);
    onClose();
  });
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
      {physical && (
        <Callout tone="info" title="Collect it at our office">
          {`${pickup?.address ? `${pickup.address}${pickup.hours ? ` (${pickup.hours})` : ''}. ` : ''}We’ll tell you when it’s ready. Bring your claim reference.`}
        </Callout>
      )}
      <Input
        label={physical ? 'Phone number we can reach you on' : 'Phone number to receive it'}
        keyboardType="phone-pad"
        value={phone ?? defaultPhone}
        onChangeText={(v) => {
          setPhone(v);
          claim.clearField('phone');
        }}
        error={claim.fields.phone}
        testID="gift-phone"
      />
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
  gift: { padding: 0, overflow: 'hidden' },
  picture: {
    height: 180,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  img: { width: '100%', height: '100%' },
  pill: {
    position: 'absolute',
    top: SPACE(3),
    left: SPACE(3),
    backgroundColor: 'rgba(0,0,0,0.8)',
    borderRadius: 999,
    paddingHorizontal: SPACE(3),
    paddingVertical: SPACE(1),
  },
  bar: {
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
    marginTop: SPACE(3),
    marginBottom: SPACE(1),
  },
  fill: { height: '100%', borderRadius: 4 },
});

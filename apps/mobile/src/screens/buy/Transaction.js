import { InlineBanner } from '../../components/Banners';
import { Share, StyleSheet, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Clipboard from '@react-native-clipboard/clipboard';
import { useState } from 'react';
import { formatNaira } from '@nine/shared';
import {
  CheckCircle2,
  Clock,
  Copy,
  RefreshCw,
  Repeat,
  Share2,
  XCircle,
} from '../../components/icons';
import { Button, Callout, Card, Loading, Screen, T } from '../../components/ui';
import { api } from '../../api/client';
import { formatToken, PENDING } from '../../lib/catalogue';
import { useSubmit } from '../../lib/useSubmit';
import { SPACE, useTheme } from '../../theme';

const lagos = (iso) =>
  iso
    ? new Date(iso).toLocaleString('en-NG', {
        timeZone: 'Africa/Lagos',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';

/** Receipt for one order. Polls while the provider hasn't confirmed yet. */
export default function Transaction({ route, navigation }) {
  const { colors } = useTheme();
  const qc = useQueryClient();
  const { reference, fresh } = route.params || {};
  const [copied, setCopied] = useState(false);
  const q = useQuery({
    queryKey: ['transaction', reference],
    queryFn: () => api(`/transactions/${encodeURIComponent(reference)}`),
    refetchInterval: (s) => (PENDING.includes(s.state.data?.transaction?.status) ? 10_000 : false),
  });
  const requery = useSubmit(async () => {
    const r = await api(`/transactions/${encodeURIComponent(reference)}/requery`, {
      method: 'POST',
    });
    qc.setQueryData(['transaction', reference], (old) => ({
      ...old,
      transaction: { ...old?.transaction, ...r.transaction },
    }));
    qc.invalidateQueries({ queryKey: ['dashboard'] });
  });

  if (q.isPending) return <Loading />;
  if (q.isError)
    return (
      <Screen edges={['left', 'right']}>
        <Callout tone="danger">{q.error.message}</Callout>
        <Button title="Try again" onPress={() => q.refetch()} />
      </Screen>
    );

  const t = q.data.transaction;
  const pending = PENDING.includes(t.status);
  const head = pending
    ? { icon: Clock, tone: colors.warning, title: 'Processing' }
    : t.status === 'successful'
      ? { icon: CheckCircle2, tone: colors.success, title: 'Payment successful' }
      : {
          icon: XCircle,
          tone: colors.danger,
          title: t.status === 'reversed' ? 'Reversed' : 'Payment failed',
        };
  const token = t.secrets?.token;
  const cards = t.secrets?.cards || [];

  const rows = [
    ['Service', `${t.service.shortName}${t.variation ? ` · ${t.variation}` : ''}`],
    ['Beneficiary', t.beneficiary],
    t.customerName && ['Customer', t.customerName],
    t.customerAddress && ['Address', t.customerAddress],
    t.units && ['Units', t.units],
    t.quantity > 1 && ['Quantity', String(t.quantity)],
    ['Amount', formatNaira(t.amount)],
    t.fee > 0 && ['Service fee', formatNaira(t.fee)],
    t.discount - (t.promoDiscount || 0) > 0 && [
      'Discount',
      `−${formatNaira(t.discount - (t.promoDiscount || 0))}`,
    ],
    t.promoDiscount > 0 && ['Promo code', `−${formatNaira(t.promoDiscount)}`],
    ['Total paid', formatNaira(t.total)],
    t.cashback > 0 && ['Cashback', `+${formatNaira(t.cashback)} to your wallet`],
    ['Reference', t.reference],
    ['Date', lagos(t.createdAt)],
  ].filter(Boolean);

  const share = () =>
    Share.share({
      message: [
        'The Nine Energy — receipt',
        `${head.title}`,
        ...(token ? [`Token: ${formatToken(token)}`] : []),
        ...rows.map(([k, v]) => `${k}: ${v}`),
      ].join('\n'),
    });

  const again = () => {
    const params = {
      category: t.service.category,
      service: t.service.code,
      beneficiary: t.beneficiary,
    };
    if (t.service.category === 'airtime' || t.service.category === 'electricity-bill')
      params.amount = t.amount;
    navigation.navigate('Buy', params);
  };

  return (
    <Screen edges={['left', 'right']} refreshing={q.isRefetching} onRefresh={q.refetch}>
      <View style={{ alignItems: 'center' }}>
        <head.icon size={56} color={head.tone} />
        <T
          variant="heading"
          style={{ marginTop: SPACE(3) }}
          accessibilityRole="header"
          testID="receipt-status"
        >
          {head.title}
        </T>
        <T variant="title" color={colors.primaryInk} style={{ marginTop: SPACE(1) }}>
          {formatNaira(t.total)}
        </T>
        {t.message && (
          <T variant="muted" style={{ textAlign: 'center', marginTop: SPACE(2) }}>
            {t.message}
          </T>
        )}
      </View>

      {fresh &&
        t.status === 'successful' &&
        !token &&
        t.service.category === 'electricity-bill' && (
          <Callout tone="info" style={{ marginTop: SPACE(4) }}>
            Your token is on its way. It will show here and arrive by SMS.
          </Callout>
        )}

      {token && (
        <Card style={[styles.token, { borderColor: colors.primary }]}>
          <T
            variant="small"
            color={colors.primaryInk}
            style={{ fontWeight: '700', letterSpacing: 1 }}
          >
            YOUR ELECTRICITY TOKEN
          </T>
          <View
            testID="receipt-token"
            accessible
            accessibilityLabel={`Token ${String(token).split('').join(' ')}`}
            style={styles.tokenGroups}
          >
            {/* Wraps between groups of digits, never inside one, so the token is never cut off. */}
            {formatToken(token)
              .split('-')
              .map((g, i, all) => (
                <T key={`${i}-${g}`} selectable style={styles.tokenText}>
                  {i < all.length - 1 ? `${g}-` : g}
                </T>
              ))}
          </View>
          {t.units && (
            <T variant="muted">{/[a-z]/i.test(String(t.units)) ? t.units : `${t.units} units`}</T>
          )}
          <Button
            title={copied ? 'Copied' : 'Copy token'}
            variant="secondary"
            icon={Copy}
            style={{ marginTop: SPACE(3) }}
            onPress={() => {
              Clipboard.setString(String(token));
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          />
        </Card>
      )}

      {cards.length > 0 && (
        <Card style={{ marginTop: SPACE(4) }}>
          <T style={{ fontWeight: '700', marginBottom: SPACE(2) }}>Your PINs</T>
          {cards.map((c, i) => (
            <View key={`${c.serial}-${i}`} style={{ paddingVertical: SPACE(1.5) }}>
              <T selectable style={{ fontSize: 18, fontWeight: '700' }}>
                {c.pin}
              </T>
              {c.serial && <T variant="small">{`Serial ${c.serial}`}</T>}
            </View>
          ))}
        </Card>
      )}

      <Card style={{ marginTop: SPACE(4) }}>
        {rows.map(([k, v]) => (
          <View key={k} style={[styles.row, { borderColor: colors.border }]}>
            <T variant="muted">{k}</T>
            <T selectable style={{ flexShrink: 1, textAlign: 'right', marginLeft: SPACE(4) }}>
              {v}
            </T>
          </View>
        ))}
      </Card>

      {requery.message && (
        <Callout tone="danger" style={{ marginTop: SPACE(4) }}>
          {requery.message}
        </Callout>
      )}
      <View style={{ gap: SPACE(3), marginTop: SPACE(5) }}>
        {pending && (
          <Button
            title="Check status"
            icon={RefreshCw}
            variant="secondary"
            loading={requery.pending}
            onPress={() => requery.run()}
          />
        )}
        <InlineBanner
          placement={
            route.params?.fresh && t.status === 'successful' ? 'purchase_success' : 'receipt'
          }
          style={{ marginTop: 0 }}
        />
        <Button title="Share receipt" icon={Share2} onPress={share} />
        {!pending && <Button title="Buy again" icon={Repeat} variant="secondary" onPress={again} />}
        {t.status !== 'successful' && (
          <Button
            title="Get help with this"
            variant="secondary"
            onPress={() => navigation.navigate('NewTicket', { transactionReference: t.reference })}
          />
        )}
        <Button
          title="Back to home"
          variant="ghost"
          onPress={() => navigation.navigate('Tabs', { screen: 'Home' })}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  token: { marginTop: SPACE(5), alignItems: 'center', borderWidth: 1.5 },
  tokenText: {
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: 1,
    fontVariant: ['tabular-nums'],
  },
  tokenGroups: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    marginVertical: SPACE(2),
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: SPACE(2.5),
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});

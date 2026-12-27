import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Clipboard from '@react-native-clipboard/clipboard';
import { formatNaira } from '@nine/shared';
import { ArrowDownLeft, ArrowUpRight, Copy, CreditCard, Landmark } from '../../components/icons';
import { Button, Callout, Card, Input, Loading, Screen, T } from '../../components/ui';
import Chips from '../../components/Chips';
import { api } from '../../api/client';
import { newIdempotencyKey, toKobo, useBootstrap } from '../../lib/catalogue';
import { shortDate } from '../../lib/format';
import { useSubmit } from '../../lib/useSubmit';
import { SPACE, useTheme } from '../../theme';

const PRESETS = [100_000, 200_000, 500_000, 1_000_000, 2_000_000];
export default function Wallet({ navigation }) {
  const { colors } = useTheme();
  const withdrawals = useBootstrap().data?.features?.withdrawals;
  const qc = useQueryClient();
  const w = useQuery({ queryKey: ['wallet'], queryFn: () => api('/wallet') });
  const history = useQuery({
    queryKey: ['wallet', 'history'],
    queryFn: () => api('/wallet/history?pageSize=20'),
  });
  const [amountText, setAmountText] = useState('');
  const [copied, setCopied] = useState(false);
  const amount = toKobo(amountText);
  const key = useRef(null);

  const fee = useQuery({
    queryKey: ['wallet', 'quote', amount],
    queryFn: () => api(`/wallet/quote?amount=${amount}`),
    enabled: Boolean(amount),
    retry: false,
  });

  const fund = useSubmit(async () => {
    key.current ||= newIdempotencyKey();
    const r = await api('/wallet/fund', {
      method: 'POST',
      body: { amount },
      headers: { 'Idempotency-Key': key.current },
    });
    key.current = null;
    const f = r.funding;
    if (!f.authorizationUrl) throw new Error('We couldn’t start the payment. Please try again.');
    navigation.navigate('WebPage', {
      url: f.authorizationUrl,
      title: 'Pay',
      returnPaths: ['/app/wallet/callback', '/app/wallet'],
      onReturn: { screen: 'FundingResult', params: { reference: f.reference } },
    });
  });

  const va = useSubmit(async () => {
    await api('/wallet/virtual-account', { method: 'POST' });
    qc.invalidateQueries({ queryKey: ['wallet'] });
  });

  if (w.isPending) return <Loading />;
  if (w.isError)
    return (
      <Screen edges={['left', 'right']}>
        <Callout tone="danger">{w.error.message}</Callout>
        <Button title="Try again" onPress={() => w.refetch()} />
      </Screen>
    );
  const d = w.data;
  const limits = d.funding?.limits || {};
  const account = d.virtualAccount;

  return (
    <Screen
      edges={['left', 'right']}
      refreshing={w.isRefetching}
      onRefresh={() => {
        w.refetch();
        history.refetch();
      }}
    >
      <Card style={{ borderColor: colors.primary }}>
        <T variant="muted">Wallet balance</T>
        <T variant="title" style={{ fontSize: 34, lineHeight: 42 }} testID="wallet-balance">
          {formatNaira(d.balance)}
        </T>
        {d.status !== 'active' && (
          <Callout tone="warning" style={{ marginTop: SPACE(3), marginBottom: 0 }}>
            Your wallet is on hold. Please contact support.
          </Callout>
        )}
      </Card>

      {d.virtualAccountsEnabled && (
        <Card style={{ marginTop: SPACE(4) }}>
          <View style={styles.row}>
            <Landmark size={22} color={colors.primary} />
            <T variant="heading" style={{ marginLeft: SPACE(2) }}>
              Bank transfer
            </T>
          </View>
          {account ? (
            <>
              <T variant="muted" style={{ marginTop: SPACE(2) }}>
                Transfer to this account and your wallet is credited automatically.
              </T>
              <T selectable style={styles.acct} testID="va-number">
                {account.accountNumber}
              </T>
              <T>{account.bankName}</T>
              <T variant="small">{account.accountName}</T>
              <Button
                title={copied ? 'Copied' : 'Copy account number'}
                variant="secondary"
                icon={Copy}
                style={{ marginTop: SPACE(3) }}
                onPress={() => {
                  Clipboard.setString(account.accountNumber);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
              />
            </>
          ) : (
            <>
              <T variant="muted" style={{ marginVertical: SPACE(2) }}>
                Get your own account number. Money you send to it lands in your wallet.
              </T>
              {va.message && <Callout tone="danger">{va.message}</Callout>}
              <Button
                title="Get my account number"
                variant="secondary"
                loading={va.pending}
                onPress={() => va.run()}
              />
            </>
          )}
        </Card>
      )}

      <Card style={{ marginTop: SPACE(4) }}>
        <View style={[styles.row, { marginBottom: SPACE(3) }]}>
          <CreditCard size={22} color={colors.primary} />
          <T variant="heading" style={{ marginLeft: SPACE(2) }}>
            Card, bank or USSD
          </T>
        </View>
        <Chips
          label="Amount"
          value={amount}
          onChange={(a) => {
            setAmountText(String(a / 100));
            fund.clearField('amount');
          }}
          items={PRESETS.map((a) => ({ value: a, label: formatNaira(a).replace('.00', '') }))}
        />
        <Input
          style={{ marginTop: SPACE(3) }}
          label="Amount (₦)"
          keyboardType="decimal-pad"
          value={amountText}
          onChangeText={(v) => {
            setAmountText(v);
            fund.clearField('amount');
          }}
          placeholder={
            limits.minFunding
              ? `Min ${formatNaira(limits.minFunding).replace('.00', '')}`
              : undefined
          }
          error={fund.fields.amount || fee.error?.fields?.amount}
          testID="fund-amount"
        />
        {fee.data && (
          <View style={{ marginBottom: SPACE(3) }}>
            {fee.data.fee > 0 ? (
              <T variant="small">{`Card fee ${formatNaira(fee.data.fee)} · you pay ${formatNaira(fee.data.gross)}`}</T>
            ) : (
              <T variant="small">No fee. You pay exactly this amount.</T>
            )}
          </View>
        )}
        {fund.message && <Callout tone="danger">{fund.message}</Callout>}
        <Button
          title={fee.data ? `Pay ${formatNaira(fee.data.gross)}` : 'Continue'}
          disabled={!amount || fee.isError || d.status !== 'active'}
          loading={fund.pending}
          onPress={() => fund.run()}
          testID="fund-submit"
        />
        <T variant="small" style={{ marginTop: SPACE(2), textAlign: 'center' }}>
          Secured by our payment partner. We never see your card details.
        </T>
      </Card>

      {withdrawals && (
        <Button
          title="Withdraw earnings to a bank"
          variant="secondary"
          icon={Landmark}
          style={{ marginTop: SPACE(4) }}
          onPress={() => navigation.navigate('Withdraw')}
        />
      )}

      <T
        variant="heading"
        style={{ marginTop: SPACE(7), marginBottom: SPACE(3) }}
        accessibilityRole="header"
      >
        Wallet history
      </T>
      {history.data?.items?.length === 0 && <T variant="muted">No wallet activity yet.</T>}
      {history.data?.items?.map((h) => {
        const credit = h.direction === 'credit';
        const Icon = credit ? ArrowDownLeft : ArrowUpRight;
        return (
          <View
            key={`${h.id || h.reference}-${h.createdAt}`}
            style={[styles.item, { borderColor: colors.border }]}
          >
            <Icon size={20} color={credit ? colors.success : colors.muted} />
            <View style={{ flex: 1, marginHorizontal: SPACE(3) }}>
              <T numberOfLines={1}>{h.description || h.label}</T>
              <T variant="small">{shortDate(h.createdAt)}</T>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <T style={{ fontWeight: '700' }} color={credit ? colors.success : colors.text}>
                {`${credit ? '+' : '−'}${formatNaira(Math.abs(h.amount))}`}
              </T>
              <T variant="small">{formatNaira(h.balanceAfter)}</T>
            </View>
          </View>
        );
      })}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  acct: { fontSize: 30, fontWeight: '800', letterSpacing: 2, marginTop: SPACE(3) },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACE(3),
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});

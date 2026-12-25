import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { formatNaira } from '@nine/shared';
import { CheckCircle2 } from '../../components/icons';
import { Button, Callout, Card, Input, Loading, Screen, T } from '../../components/ui';
import Select from '../../components/Select';
import PayPinSheet from '../../components/PayPinSheet';
import { api } from '../../api/client';
import { useAuth } from '../../auth/AuthProvider';
import { toKobo } from '../../lib/catalogue';
import { shortDate } from '../../lib/format';
import { useSubmit } from '../../lib/useSubmit';
import { SPACE, useTheme } from '../../theme';

const STATUS_TEXT = {
  pending: 'Waiting for approval',
  processing: 'On its way to your bank',
  paid: 'Paid',
  rejected: 'Not approved: money returned',
  failed: 'Transfer failed: money returned',
};

/** Withdraw earnings (referral rewards and cashback) to a bank account. */
export default function Withdraw({ navigation }) {
  const { colors } = useTheme();
  const { user } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['withdrawals'], queryFn: () => api('/withdrawals') });
  const d = q.data;
  const most = d ? Math.max(0, d.available - d.fee) : 0;
  const canWithdraw = Boolean(d?.enabled && most >= d.min);
  const banks = useQuery({
    queryKey: ['withdrawals', 'banks'],
    queryFn: () => api('/withdrawals/banks'),
    enabled: canWithdraw,
    staleTime: 3600_000,
  });
  const [bankCode, setBankCode] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [amount, setAmount] = useState('');
  const [account, setAccount] = useState(null);
  const [pinOpen, setPinOpen] = useState(false);
  const [sent, setSent] = useState(null);

  const lookup = useSubmit((body) => api('/withdrawals/resolve', { method: 'POST', body }));
  const resolve = lookup.run; // stable between renders
  useEffect(() => {
    setAccount(null);
    if (!bankCode || accountNumber.length !== 10) return;
    let live = true;
    resolve({ bankCode, accountNumber }).then((r) => live && r && setAccount(r));
    return () => {
      live = false;
    };
  }, [bankCode, accountNumber, resolve]);

  const kobo = toKobo(amount) || 0;
  const submit = useSubmit(async ({ pin }) => {
    const out = await api('/withdrawals', {
      method: 'POST',
      body: { bankCode, accountNumber, amount: kobo, pin },
    });
    setPinOpen(false);
    setAmount('');
    setSent(out);
    qc.invalidateQueries({ queryKey: ['withdrawals'] });
    qc.invalidateQueries({ queryKey: ['wallet'] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
    return out;
  });

  if (q.isPending) return <Loading />;
  if (q.isError)
    return (
      <Screen edges={['left', 'right']}>
        <Callout tone="danger">{q.error.message}</Callout>
      </Screen>
    );
  if (!d.enabled)
    return (
      <Screen edges={['left', 'right']}>
        <T variant="title">Withdraw earnings</T>
        <Callout tone="info">
          Withdrawals aren’t available right now. Please check back later.
        </Callout>
      </Screen>
    );

  return (
    <Screen edges={['left', 'right']} refreshing={q.isRefetching} onRefresh={q.refetch}>
      <T variant="title">Withdraw earnings</T>
      <T variant="muted" style={{ marginBottom: SPACE(4) }}>
        Send what you’ve earned from referrals and cashback to your bank. Money you added stays in
        your wallet for purchases.
      </T>
      <Card style={{ alignItems: 'center' }}>
        <T variant="muted">You can withdraw</T>
        <T style={styles.big} testID="withdrawable">
          {formatNaira(most)}
        </T>
        <T variant="small">{`${formatNaira(d.fee)} fee · smallest ${formatNaira(d.min)}`}</T>
      </Card>

      {sent && (
        <Callout tone="success" style={{ marginTop: SPACE(4) }}>
          {`Request sent: ${formatNaira(sent.amount)} to ${sent.bankName}. We’ll tell you when it’s paid.`}
        </Callout>
      )}

      {!canWithdraw ? (
        <Callout tone="info" style={{ marginTop: SPACE(4) }}>
          {`You need at least ${formatNaira(d.min + d.fee)} in earnings to withdraw.`}
        </Callout>
      ) : (
        <Card style={{ marginTop: SPACE(4) }}>
          <Select
            label="Bank"
            placeholder={banks.isPending ? 'Loading banks…' : 'Choose your bank'}
            options={(banks.data?.items || []).map((b) => ({ value: b.code, label: b.name }))}
            value={bankCode}
            onChange={setBankCode}
            testID="bank"
          />
          <Input
            label="Account number"
            keyboardType="number-pad"
            maxLength={10}
            value={accountNumber}
            onChangeText={(v) => setAccountNumber(v.replace(/\D/g, '').slice(0, 10))}
            error={lookup.fields.accountNumber || lookup.message}
            hint={lookup.pending ? 'Checking…' : undefined}
            testID="account-number"
          />
          {account && (
            <View style={styles.name} testID="account-name">
              <CheckCircle2 size={18} color={colors.success} />
              <T color={colors.success} style={{ marginLeft: SPACE(2), fontWeight: '700' }}>
                {account.accountName}
              </T>
            </View>
          )}
          <Input
            label="Amount (₦)"
            keyboardType="decimal-pad"
            value={amount}
            onChangeText={(v) => setAmount(v.replace(/[^\d.]/g, '').slice(0, 12))}
            error={submit.fields.amount}
            hint={
              kobo
                ? `${formatNaira(kobo + d.fee)} leaves your wallet, including the fee`
                : `Up to ${formatNaira(most)}`
            }
            testID="withdraw-amount"
          />
          {submit.message && !pinOpen && <Callout tone="danger">{submit.message}</Callout>}
          <Button
            title={kobo ? `Withdraw ${formatNaira(kobo)}` : 'Withdraw'}
            disabled={!account || !kobo}
            onPress={() => setPinOpen(true)}
            testID="withdraw-submit"
          />
        </Card>
      )}

      <T variant="heading" style={{ marginTop: SPACE(6), marginBottom: SPACE(2) }}>
        Your withdrawals
      </T>
      {d.items.length === 0 && <T variant="muted">None yet.</T>}
      {d.items.map((w) => (
        <View key={w.id} style={[styles.row, { borderColor: colors.border }]}>
          <View style={{ flex: 1 }}>
            <T>{`${w.bankName} ${w.accountNumber}`}</T>
            <T variant="small">{`${STATUS_TEXT[w.status]} · ${shortDate(w.createdAt)}`}</T>
          </View>
          <T style={{ fontWeight: '700' }}>{formatNaira(w.amount)}</T>
        </View>
      ))}

      <PayPinSheet
        open={pinOpen}
        onClose={() => setPinOpen(false)}
        title="Confirm withdrawal"
        subtitle={account ? `${formatNaira(kobo)} to ${account.accountName}` : undefined}
        hasPin={user?.hasPin}
        onSetPin={() => {
          setPinOpen(false);
          navigation.navigate('PinSetup');
        }}
        pay={(p) => submit.run(p)}
        pending={submit.pending}
        error={submit.error}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  big: { fontSize: 34, fontWeight: '800', marginVertical: SPACE(2) },
  name: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACE(4),
    marginTop: -SPACE(2),
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACE(3),
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});

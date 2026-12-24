import { useEffect } from 'react';
import { View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { formatNaira } from '@nine/shared';
import { CheckCircle2, Clock, XCircle } from '../../components/icons';
import { Button, Callout, Loading, Screen, T } from '../../components/ui';
import { api } from '../../api/client';
import { SPACE, useTheme } from '../../theme';

/**
 * After the checkout page: ask the server to confirm with the payment provider. The wallet is
 * only credited by the server (verify or webhook), never by the app.
 */
export default function FundingResult({ route, navigation }) {
  const { colors } = useTheme();
  const qc = useQueryClient();
  const { reference } = route.params || {};
  const q = useQuery({
    queryKey: ['funding', reference],
    queryFn: () =>
      api(`/wallet/fundings/${encodeURIComponent(reference)}/verify`, { method: 'POST' }),
    refetchInterval: (s) =>
      ['pending', 'initiated'].includes(s.state.data?.funding?.status) ? 5000 : false,
  });
  const status = q.data?.funding?.status;
  useEffect(() => {
    if (status === 'successful') {
      qc.invalidateQueries({ queryKey: ['wallet'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    }
  }, [status, qc]);

  if (q.isPending) return <Loading />;
  if (q.isError)
    return (
      <Screen edges={['left', 'right']}>
        <Callout tone="danger">{q.error.message}</Callout>
        <Button title="Check again" onPress={() => q.refetch()} />
      </Screen>
    );
  const f = q.data.funding;
  const head =
    f.status === 'successful'
      ? {
          icon: CheckCircle2,
          tone: colors.success,
          title: 'Wallet funded',
          text: `${formatNaira(f.amount)} has been added to your wallet.`,
        }
      : ['pending', 'initiated', 'review'].includes(f.status)
        ? {
            icon: Clock,
            tone: colors.warning,
            title: f.status === 'review' ? 'Being checked' : 'Waiting for your bank',
            text:
              f.failureReason ||
              'We’ll credit your wallet as soon as the payment is confirmed. You can leave this screen.',
          }
        : {
            icon: XCircle,
            tone: colors.danger,
            title: 'Payment not completed',
            text: f.failureReason || 'No money was taken. You can try again.',
          };
  return (
    <Screen edges={['left', 'right']}>
      <View style={{ alignItems: 'center', marginTop: SPACE(8) }}>
        <head.icon size={64} color={head.tone} />
        <T
          variant="title"
          style={{ marginTop: SPACE(4), textAlign: 'center' }}
          testID="funding-status"
        >
          {head.title}
        </T>
        <T variant="muted" style={{ marginTop: SPACE(2), textAlign: 'center' }}>
          {head.text}
        </T>
        {typeof q.data.balance === 'number' && (
          <T style={{ marginTop: SPACE(4) }}>{`Balance: ${formatNaira(q.data.balance)}`}</T>
        )}
      </View>
      <View style={{ gap: SPACE(3), marginTop: SPACE(10) }}>
        <Button title="Done" onPress={() => navigation.navigate('Tabs', { screen: 'Home' })} />
        {!['successful', 'pending', 'initiated', 'review'].includes(f.status) && (
          <Button
            title="Try again"
            variant="secondary"
            onPress={() => navigation.replace('Wallet')}
          />
        )}
      </View>
    </Screen>
  );
}

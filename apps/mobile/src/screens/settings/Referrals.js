import { useState } from 'react';
import { Share, StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import Clipboard from '@react-native-clipboard/clipboard';
import { formatNaira } from '@nine/shared';
import { Copy, Share2 } from '../../components/icons';
import { Button, Callout, Card, Loading, Screen, T } from '../../components/ui';
import { api } from '../../api/client';
import { API_URL } from '../../config';
import { shortDate } from '../../lib/format';
import { SPACE, useTheme } from '../../theme';

const naira = (k) => formatNaira(k).replace('.00', '');

export default function Referrals() {
  const { colors } = useTheme();
  const q = useQuery({ queryKey: ['referrals'], queryFn: () => api('/referrals') });
  const [copied, setCopied] = useState(false);
  if (q.isPending) return <Loading />;
  if (q.isError)
    return (
      <Screen edges={['left', 'right']}>
        <Callout tone="danger">{q.error.message}</Callout>
      </Screen>
    );
  const r = q.data;
  const p = r.program;
  const link = `${API_URL}/signup?ref=${encodeURIComponent(r.code)}`;
  const offer =
    p.refereeBonus > 0
      ? `Sign up to The Nine Energy with my code ${r.code} and get ${naira(p.refereeBonus)}: ${link}`
      : `Pay for airtime, data, electricity and TV on The Nine Energy. Use my code ${r.code}: ${link}`;
  return (
    <Screen edges={['left', 'right']} refreshing={q.isRefetching} onRefresh={q.refetch}>
      <T variant="title">Refer & earn</T>
      {p.enabled ? (
        <T variant="muted" style={{ marginBottom: SPACE(5) }}>
          {`Earn ${naira(p.referrerBonus)} when a friend joins with your code${
            p.minAmount ? ` and spends ${naira(p.minAmount)}` : ''
          }.${p.refereeBonus ? ` They get ${naira(p.refereeBonus)} too.` : ''}`}
        </T>
      ) : (
        <Callout tone="info" style={{ marginTop: SPACE(3) }}>
          Referral rewards are paused right now. You can still share your code.
        </Callout>
      )}
      <Card style={{ alignItems: 'center', borderColor: colors.primary }}>
        <T variant="muted">Your code</T>
        <T selectable style={styles.code} testID="referral-code">
          {r.code}
        </T>
        <View style={{ flexDirection: 'row', gap: SPACE(2), alignSelf: 'stretch' }}>
          <Button
            title={copied ? 'Copied' : 'Copy link'}
            icon={Copy}
            variant="secondary"
            style={{ flex: 1 }}
            onPress={() => {
              Clipboard.setString(link);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          />
          <Button
            title="Share"
            icon={Share2}
            style={{ flex: 1 }}
            onPress={() => Share.share({ message: offer })}
          />
        </View>
      </Card>
      <View style={styles.stats}>
        {[
          ['Joined', String(r.joined)],
          ['Rewarded', String(r.rewarded)],
          ['Earned', naira(r.earned)],
        ].map(([label, value]) => (
          <Card key={label} style={{ flex: 1, alignItems: 'center', paddingHorizontal: SPACE(2) }}>
            <T variant="heading">{value}</T>
            <T variant="small">{label}</T>
          </Card>
        ))}
      </View>
      {r.history.length > 0 && (
        <>
          <T variant="heading" style={{ marginTop: SPACE(6), marginBottom: SPACE(2) }}>
            History
          </T>
          {r.history.map((h, i) => (
            <View key={`${h.at}-${i}`} style={[styles.row, { borderColor: colors.border }]}>
              <View style={{ flex: 1 }}>
                <T>{h.name}</T>
                <T variant="small">{shortDate(h.at)}</T>
              </View>
              <T
                color={h.status === 'credited' ? colors.success : colors.muted}
                style={{ fontWeight: '700' }}
              >
                {h.status === 'credited' ? `+${naira(h.amount)}` : 'Pending'}
              </T>
            </View>
          ))}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  code: { fontSize: 32, fontWeight: '800', letterSpacing: 3, marginVertical: SPACE(3) },
  stats: { flexDirection: 'row', gap: SPACE(2), marginTop: SPACE(4) },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACE(3),
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});

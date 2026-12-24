import { Alert, Linking, StyleSheet, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { formatNaira } from '@nine/shared';
import { Button, Callout, Card, Screen, T } from '../../components/ui';
import { api } from '../../api/client';
import { API_URL } from '../../config';
import { shortDate } from '../../lib/format';
import { useSubmit } from '../../lib/useSubmit';
import { SPACE, useTheme } from '../../theme';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function describeSchedule(s) {
  const time = s.timeOfDay ? ` at ${String(s.timeOfDay).slice(0, 5)}` : '';
  if (s.frequency === 'daily') return `Every day${time}`;
  if (s.frequency === 'weekly') return `Every ${DAYS[s.dayOfWeek] || 'week'}${time}`;
  if (s.frequency === 'monthly') return `Monthly on day ${s.dayOfMonth}${time}`;
  if (s.frequency === 'once') return `Once${time}`;
  return s.frequency;
}

/** Auto top-ups. They're set up on the website; here they can be paused, resumed or cancelled. */
export default function Scheduled() {
  const { colors } = useTheme();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['scheduled'], queryFn: () => api('/scheduled-purchases') });
  const change = useSubmit(async (id, status) => {
    await api(`/scheduled-purchases/${id}`, { method: 'PATCH', body: { status } });
    qc.invalidateQueries({ queryKey: ['scheduled'] });
  });
  const items = q.data?.items || [];
  return (
    <Screen edges={['left', 'right']} refreshing={q.isRefetching} onRefresh={q.refetch}>
      <T variant="title">Auto top-ups</T>
      <T variant="muted" style={{ marginBottom: SPACE(5) }}>
        Purchases that run on a schedule and are paid from your wallet.
      </T>
      {(q.isError || change.message) && (
        <Callout tone="danger">{change.message || q.error.message}</Callout>
      )}
      {q.isSuccess && items.length === 0 && <T variant="muted">You have no auto top-ups.</T>}
      {items.map((s) => (
        <Card key={s.id} style={{ marginBottom: SPACE(3) }}>
          <T style={{ fontWeight: '700' }}>
            {s.label || `${s.service?.name || 'Purchase'} · ${s.beneficiary}`}
          </T>
          <T variant="muted">
            {[s.service?.name, s.variationName, s.amount != null ? formatNaira(s.amount) : null]
              .filter(Boolean)
              .join(' · ')}
          </T>
          <T variant="small" style={{ marginTop: SPACE(1) }}>
            {describeSchedule(s)}
          </T>
          <T
            variant="small"
            color={s.status === 'active' ? colors.success : colors.warning}
            style={{ fontWeight: '700' }}
          >
            {s.status === 'active'
              ? `Next: ${shortDate(s.nextRunAt)}`
              : s.status === 'paused'
                ? 'Paused'
                : 'Finished'}
          </T>
          {s.status !== 'completed' && (
            <View style={styles.actions}>
              <Button
                title={s.status === 'active' ? 'Pause' : 'Resume'}
                variant="secondary"
                style={{ flex: 1 }}
                onPress={() => change.run(s.id, s.status === 'active' ? 'paused' : 'active')}
              />
              <Button
                title="Cancel"
                variant="ghost"
                style={{ flex: 1 }}
                onPress={() =>
                  Alert.alert('Cancel this auto top-up?', 'It won’t run again.', [
                    { text: 'Keep', style: 'cancel' },
                    {
                      text: 'Cancel it',
                      style: 'destructive',
                      onPress: () => change.run(s.id, 'cancelled'),
                    },
                  ])
                }
              />
            </View>
          )}
        </Card>
      ))}
      <Button
        title="Set up a new one on the website"
        variant="secondary"
        style={{ marginTop: SPACE(4) }}
        onPress={() => Linking.openURL(`${API_URL}/app/scheduled`)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', gap: SPACE(2), marginTop: SPACE(3) },
});

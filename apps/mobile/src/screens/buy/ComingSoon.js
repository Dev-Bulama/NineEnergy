import { useState } from 'react';
import { View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BellRing, CheckCircle2 } from '../../components/icons';
import { Button, Callout, Card, Screen, T } from '../../components/ui';
import { api } from '../../api/client';
import { SOON_COPY, SOON_SERVICES } from '../../lib/catalogue';
import { useSubmit } from '../../lib/useSubmit';
import { SPACE, useTheme } from '../../theme';

/** Coming-soon services (gas and oil delivery, NECO PINs): what's coming, and "tell me". */
export default function ComingSoon({ route }) {
  const { colors } = useTheme();
  const qc = useQueryClient();
  const slug = SOON_SERVICES.includes(route.params?.slug) ? route.params.slug : 'gas';
  const copy = SOON_COPY[slug];
  const Icon = copy.icon;
  const mine = useQuery({ queryKey: ['waitlist', 'me'], queryFn: () => api('/waitlist/me') });
  const [done, setDone] = useState(false);
  const join = useSubmit(async () => {
    await api('/waitlist', { method: 'POST', body: { product: slug } });
    setDone(true);
    qc.invalidateQueries({ queryKey: ['waitlist', 'me'] });
  });
  const joined = done || mine.data?.products?.includes(slug);
  return (
    <Screen edges={['left', 'right']}>
      <Icon size={44} color={colors.primary} />
      <T variant="title" style={{ marginTop: SPACE(4) }}>
        {copy.name}
      </T>
      <T variant="muted" style={{ marginTop: SPACE(2), marginBottom: SPACE(5) }}>
        Coming soon to The Nine Energy.
      </T>
      <Card style={{ marginBottom: SPACE(5) }}>
        {copy.points.map((p) => (
          <View
            key={p}
            style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: SPACE(1.5) }}
          >
            <CheckCircle2 size={20} color={colors.success} />
            <T style={{ marginLeft: SPACE(3), flex: 1 }}>{p}</T>
          </View>
        ))}
      </Card>
      {join.message && <Callout tone="danger">{join.message}</Callout>}
      {joined ? (
        <Callout tone="success" title="You’re on the list">
          {`We’ll let you know when ${copy.short} launches.`}
        </Callout>
      ) : (
        <Button
          title="Tell me when it launches"
          icon={BellRing}
          loading={join.pending}
          onPress={() => join.run()}
        />
      )}
    </Screen>
  );
}

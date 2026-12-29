import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Star } from '../../components/icons';
import { Button, Callout, Card, LinkText, Loading, Screen, T } from '../../components/ui';
import { api } from '../../api/client';
import { naira, shortDate } from '../../lib/format';
import { openExternal, openWebsite } from '../../lib/website';
import { useSubmit } from '../../lib/useSubmit';
import { SPACE, useTheme } from '../../theme';

/** Star colours: blank (outline) → black → blue → gold, on light discs so black shows. */
const STAR = {
  blank: { label: 'Blank', color: '#A3A3A3', fill: 'none' },
  black: { label: 'Black', color: '#0A0A0A', fill: '#0A0A0A' },
  blue: { label: 'Blue', color: '#0284C7', fill: '#0284C7' },
  gold: { label: 'Gold', color: '#E5A800', fill: '#FFC300' },
};
const RESULT = {
  waiting: 'Waiting for the draw',
  won: 'You won!',
  not_drawn: 'Not picked this time',
};

/** The five stars. `size` 'small' is the compact row on the home screen. */
export function StarRow({ stars, size = 'large', testPrefix = 'star' }) {
  const { colors } = useTheme();
  const small = size === 'small';
  return (
    <View
      style={[styles.row, small && { gap: SPACE(1.5), flexWrap: 'nowrap' }]}
      accessibilityLabel="Your stars"
    >
      {stars.map((c, i) => (
        <View
          key={i}
          testID={`${testPrefix}-${i + 1}-${c}`}
          accessible
          accessibilityLabel={`Star ${i + 1}: ${STAR[c].label}`}
          style={[styles.disc, small && styles.discSmall, { borderColor: colors.border }]}
        >
          <Star
            size={small ? 18 : 30}
            color={STAR[c].color}
            fill={STAR[c].fill}
            strokeWidth={1.5}
          />
        </View>
      ))}
    </View>
  );
}

/** Gold Stars: each qualifying top-up moves a star one colour; all gold, enter the draw. */
export default function GoldStars({ navigation }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['stars'], queryFn: () => api('/stars') });
  const [done, setDone] = useState(false);
  const enter = useSubmit(async () => {
    const out = await api('/stars/enter', { method: 'POST' });
    qc.setQueryData(['stars'], out.stars);
    setDone(true);
  });
  if (q.isPending) return <Loading />;
  if (q.isError)
    return (
      <Screen edges={['left', 'right']}>
        <Callout tone="danger">{q.error.message}</Callout>
      </Screen>
    );
  const d = q.data;
  const left = 15 - d.steps;
  return (
    <Screen edges={['left', 'right']} refreshing={q.isRefetching} onRefresh={q.refetch}>
      <T variant="title">Gold Stars</T>
      <T variant="muted" style={{ marginBottom: SPACE(5) }}>
        {`Every wallet top-up of ${naira(d.minFunding)} or more moves one star forward: blank to black, black to blue, blue to gold. When all five are gold, post your entry into the draw.`}
      </T>
      {!d.enabled ? (
        <Callout tone="info">Gold Stars isn’t running right now.</Callout>
      ) : (
        <>
          <Card>
            <StarRow stars={d.stars} />
            <T testID="stars-progress" style={{ marginVertical: SPACE(3) }}>
              {left === 0
                ? 'All five stars are gold!'
                : `${d.steps} of 15 steps. ${left} more qualifying top-up${left === 1 ? '' : 's'} to go.`}
            </T>
            <T variant="muted" style={{ marginBottom: SPACE(4) }}>
              {d.draw
                ? `Current draw: ${d.draw.title} · prize: ${d.draw.prize} · entries close ${shortDate(d.draw.closesAt)}`
                : 'No draw is open right now. Gold stars are kept until the next one.'}
            </T>
            {done ? (
              <Callout tone="success">You’re in the draw. Your stars start again.</Callout>
            ) : null}
            {enter.error ? <Callout tone="danger">{enter.error.message}</Callout> : null}
            <Button
              title="Post my entry"
              testID="stars-enter"
              disabled={!d.canEnter}
              loading={enter.pending}
              onPress={() => enter.run()}
            />
            <Button
              title="Top up wallet"
              variant="secondary"
              style={{ marginTop: SPACE(3) }}
              onPress={() => navigation.navigate('Wallet')}
            />
          </Card>
          {d.termsUrl ? (
            <LinkText
              style={{ marginTop: SPACE(4) }}
              onPress={() =>
                d.termsUrl.startsWith('/') ? openWebsite(d.termsUrl) : openExternal(d.termsUrl)
              }
            >
              Terms & conditions
            </LinkText>
          ) : null}
          {d.permitNumber ? <T variant="muted">{`Approval ${d.permitNumber}`}</T> : null}
        </>
      )}
      <T variant="heading" style={styles.h}>
        Your entries
      </T>
      {d.entries.length === 0 ? (
        <T variant="muted">No entries yet.</T>
      ) : (
        d.entries.map((e) => (
          <Card key={e.id} style={{ marginBottom: SPACE(3) }}>
            <T>{e.draw}</T>
            <T variant="muted">{`${shortDate(e.at)} · ${RESULT[e.result]}`}</T>
          </Card>
        ))
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE(2) },
  disc: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 1,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  discSmall: { width: 32, height: 32, borderRadius: 16 },
  h: { marginTop: SPACE(6), marginBottom: SPACE(3) },
});

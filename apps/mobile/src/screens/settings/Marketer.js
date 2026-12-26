import { useState } from 'react';
import { Share, StyleSheet, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Clipboard from '@react-native-clipboard/clipboard';
import { NIGERIAN_STATES } from '@nine/shared';
import { Copy, Megaphone, Share2 } from '../../components/icons';
import { Button, Callout, Card, Loading, Screen, T } from '../../components/ui';
import Select from '../../components/Select';
import Checkbox from '../../components/Checkbox';
import { api } from '../../api/client';
import { API_URL } from '../../config';
import { shortDate } from '../../lib/format';
import { useSubmit } from '../../lib/useSubmit';
import { SPACE, useTheme } from '../../theme';

/**
 * Marketer: customers who have made purchases join and get a marketer code. Everyone who signs
 * up with it is counted as theirs; admins see who and when.
 */
export default function Marketer({ navigation }) {
  const q = useQuery({ queryKey: ['marketer'], queryFn: () => api('/marketer/me') });
  if (q.isPending) return <Loading />;
  if (q.isError)
    return (
      <Screen edges={['left', 'right']}>
        <Callout tone="danger">{q.error.message}</Callout>
      </Screen>
    );
  return (
    <Screen edges={['left', 'right']} refreshing={q.isRefetching} onRefresh={q.refetch}>
      <T variant="title">Marketer</T>
      <T variant="muted" style={{ marginBottom: SPACE(5) }}>
        Sign people up to The Nine Energy with your own marketer code.
      </T>
      {q.data.isMarketer ? (
        <Dashboard m={q.data} />
      ) : (
        <Join e={q.data} onBuy={() => navigation.navigate('Services')} />
      )}
    </Screen>
  );
}

function Join({ e, onBuy }) {
  const qc = useQueryClient();
  const [state, setState] = useState('');
  const [agree, setAgree] = useState(false);
  const join = useSubmit(async () => {
    const out = await api('/marketer/join', {
      method: 'POST',
      body: { state, acceptTerms: agree },
    });
    qc.setQueryData(['marketer'], out);
    qc.invalidateQueries({ queryKey: ['me'] });
  });
  if (!e.enabled)
    return <Callout tone="info">The marketer programme isn’t open right now.</Callout>;
  const left = Math.max(0, e.minPurchases - e.purchases);
  if (!e.eligible)
    return (
      <>
        <Callout tone="info">
          {`Marketers are customers who already buy on The Nine Energy. Make ${left} more successful purchase${left === 1 ? '' : 's'} to join.`}
        </Callout>
        <T variant="muted" style={{ marginVertical: SPACE(3) }} testID="marketer-progress">
          {`${e.purchases} of ${e.minPurchases} purchases made`}
        </T>
        <Button title="Buy something" variant="secondary" onPress={onBuy} />
      </>
    );
  return (
    <Card>
      <T variant="heading" style={{ marginBottom: SPACE(3) }}>
        Become a marketer
      </T>
      {join.message && <Callout tone="danger">{join.message}</Callout>}
      <Select
        label="State you work in"
        placeholder="Choose your state"
        options={NIGERIAN_STATES.map((s) => ({ value: s, label: s }))}
        value={state}
        onChange={(v) => {
          setState(v);
          join.clearField('state');
        }}
        error={join.fields.state}
        testID="marketer-state"
      />
      <Checkbox
        checked={agree}
        onChange={(v) => {
          setAgree(v);
          join.clearField('acceptTerms');
        }}
        error={join.fields.acceptTerms}
        label="I’ll share my code honestly"
        testID="marketer-terms"
      >
        <T>I’ll only share my code honestly, and I understand The Nine Energy can suspend it.</T>
      </Checkbox>
      <Button
        title="Join as a marketer"
        icon={Megaphone}
        loading={join.pending}
        onPress={() => join.run()}
        testID="marketer-join"
      />
    </Card>
  );
}

function Dashboard({ m }) {
  const { colors } = useTheme();
  const [copied, setCopied] = useState(false);
  const link = `${API_URL}/signup?ref=${encodeURIComponent(m.code)}`;
  return (
    <>
      {m.status !== 'active' && (
        <Callout tone="warning" title="Your marketer code is suspended">
          New sign-ups can’t use it. Contact support if you think this is a mistake.
        </Callout>
      )}
      <Card style={{ alignItems: 'center', borderColor: colors.primary }}>
        <T variant="muted">Your marketer code</T>
        <T selectable style={styles.code} testID="marketer-code">
          {m.code}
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
            onPress={() =>
              Share.share({
                message: `Pay for airtime, data, electricity and TV on The Nine Energy. Sign up with my code ${m.code}: ${link}`,
              })
            }
          />
        </View>
      </Card>
      <View style={styles.stats}>
        {[
          ['Signed up', m.counts.total],
          ['Active', m.counts.active],
          ['Not bought', m.counts.pending],
        ].map(([label, value]) => (
          <Card key={label} style={{ flex: 1, alignItems: 'center', paddingHorizontal: SPACE(2) }}>
            <T variant="heading">{String(value)}</T>
            <T variant="small">{label}</T>
          </Card>
        ))}
      </View>
      <T variant="heading" style={{ marginTop: SPACE(6), marginBottom: SPACE(2) }}>
        People you signed up
      </T>
      {m.items.length === 0 ? (
        <T variant="muted">People who create an account with your code appear here.</T>
      ) : (
        m.items.map((u, i) => (
          <View key={`${u.joinedAt}-${i}`} style={[styles.row, { borderColor: colors.border }]}>
            <View style={{ flex: 1 }}>
              <T>{u.name}</T>
              <T variant="small">{shortDate(u.joinedAt)}</T>
            </View>
            <T color={u.hasPurchased ? colors.success : colors.muted} style={{ fontWeight: '700' }}>
              {u.hasPurchased ? 'Active' : 'Not bought yet'}
            </T>
          </View>
        ))
      )}
    </>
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

import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Trash2 } from '../../components/icons';
import { Button, Callout, Input, Screen, T } from '../../components/ui';
import { api } from '../../api/client';
import { useSubmit } from '../../lib/useSubmit';
import { SPACE, useTheme } from '../../theme';

/** Numbers, meters and smartcards saved while buying. Rename or remove them here. */
export default function Beneficiaries({ navigation }) {
  const { colors } = useTheme();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['beneficiaries', 'all'], queryFn: () => api('/beneficiaries') });
  const [editing, setEditing] = useState(null);
  const [nickname, setNickname] = useState('');
  const done = () => {
    qc.invalidateQueries({ queryKey: ['beneficiaries'] });
    setEditing(null);
  };
  const rename = useSubmit(async (id) => {
    await api(`/beneficiaries/${id}`, { method: 'PATCH', body: { nickname: nickname.trim() } });
    done();
  });
  const remove = useSubmit(async (id) => {
    await api(`/beneficiaries/${id}`, { method: 'DELETE' });
    done();
  });
  const items = q.data?.items || [];
  return (
    <Screen edges={['left', 'right']} refreshing={q.isRefetching} onRefresh={q.refetch}>
      <T variant="title">Saved numbers</T>
      <T variant="muted" style={{ marginBottom: SPACE(5) }}>
        Saved when you tick “Save for next time” while buying.
      </T>
      {(q.isError || rename.message || remove.message) && (
        <Callout tone="danger">{rename.message || remove.message || q.error.message}</Callout>
      )}
      {q.isSuccess && items.length === 0 && <T variant="muted">Nothing saved yet.</T>}
      {items.map((b) => (
        <View key={b.id} style={[styles.row, { borderColor: colors.border }]}>
          {editing === b.id ? (
            <View style={{ flex: 1 }}>
              <Input
                label={`Name for ${b.beneficiary}`}
                value={nickname}
                onChangeText={setNickname}
                maxLength={60}
                autoFocus
              />
              <View style={{ flexDirection: 'row', gap: SPACE(2) }}>
                <Button
                  title="Save"
                  style={{ flex: 1 }}
                  loading={rename.pending}
                  onPress={() => rename.run(b.id)}
                />
                <Button
                  title="Cancel"
                  variant="secondary"
                  style={{ flex: 1 }}
                  onPress={() => setEditing(null)}
                />
              </View>
            </View>
          ) : (
            <>
              <View style={{ flex: 1 }}>
                <T style={{ fontWeight: '700' }}>{b.nickname || b.beneficiary}</T>
                <T variant="small">{`${b.serviceName}${b.nickname ? ` · ${b.beneficiary}` : ''}`}</T>
              </View>
              <Button
                title="Buy"
                variant="ghost"
                onPress={() =>
                  navigation.navigate('Buy', {
                    category: b.category,
                    service: b.service,
                    beneficiary: b.beneficiary,
                  })
                }
                accessibilityLabel={`Buy for ${b.nickname || b.beneficiary}`}
              />
              <Button
                title=""
                icon={Pencil}
                variant="ghost"
                accessibilityLabel={`Rename ${b.nickname || b.beneficiary}`}
                onPress={() => {
                  setNickname(b.nickname || '');
                  setEditing(b.id);
                }}
              />
              <Button
                title=""
                icon={Trash2}
                variant="ghost"
                accessibilityLabel={`Remove ${b.nickname || b.beneficiary}`}
                onPress={() =>
                  Alert.alert('Remove saved number?', b.nickname || b.beneficiary, [
                    { text: 'Keep', style: 'cancel' },
                    { text: 'Remove', style: 'destructive', onPress: () => remove.run(b.id) },
                  ])
                }
              />
            </>
          )}
        </View>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACE(2.5),
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});

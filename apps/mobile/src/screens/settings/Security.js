import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { changePasswordSchema } from '@nine/shared';
import { Button, Callout, Card, Input, Screen, T } from '../../components/ui';
import { api } from '../../api/client';
import { API_URL } from '../../config';
import { shortDate } from '../../lib/format';
import { check, useSubmit } from '../../lib/useSubmit';
import { SPACE, useTheme } from '../../theme';

export default function Security() {
  const { colors } = useTheme();
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: () => api('/account/sessions') });
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '' });
  const [done, setDone] = useState(null);
  const change = useSubmit(async () => {
    const body = check(changePasswordSchema, pw);
    const r = await api('/account/password', { method: 'POST', body });
    setPw({ currentPassword: '', newPassword: '' });
    setDone(r.message);
    sessions.refetch();
  });
  const revoke = useSubmit(async (id) => {
    await api(id ? `/account/sessions/${id}` : '/account/sessions/revoke-others', {
      method: id ? 'DELETE' : 'POST',
    });
    sessions.refetch();
  });
  const set = (k) => (v) => {
    setPw((p) => ({ ...p, [k]: v }));
    setDone(null);
    change.clearField(k);
  };
  const list = sessions.data?.sessions || [];
  return (
    <Screen edges={['left', 'right']}>
      <T variant="title">Security</T>

      <T variant="heading" style={{ marginTop: SPACE(6), marginBottom: SPACE(3) }}>
        Change password
      </T>
      {done && <Callout tone="success">{done}</Callout>}
      {change.message && <Callout tone="danger">{change.message}</Callout>}
      <Input
        label="Current password"
        secure
        value={pw.currentPassword}
        onChangeText={set('currentPassword')}
        error={change.fields.currentPassword}
        autoComplete="current-password"
      />
      <Input
        label="New password"
        secure
        value={pw.newPassword}
        onChangeText={set('newPassword')}
        error={change.fields.newPassword}
        autoComplete="new-password"
        hint="At least 8 characters with a letter and a number."
      />
      <Button
        title="Change password"
        loading={change.pending}
        onPress={() => change.run()}
        disabled={!pw.currentPassword || !pw.newPassword}
      />

      <T variant="heading" style={{ marginTop: SPACE(8), marginBottom: SPACE(3) }}>
        Signed-in devices
      </T>
      {(sessions.isError || revoke.message) && (
        <Callout tone="danger">{revoke.message || sessions.error.message}</Callout>
      )}
      {list.map((s) => (
        <View key={s.id} style={[styles.session, { borderColor: colors.border }]}>
          <View style={{ flex: 1 }}>
            <T style={{ fontWeight: '700' }}>{s.device || s.platform || 'Device'}</T>
            <T variant="small">
              {s.current ? 'This device' : `Last active ${shortDate(s.lastActiveAt)}`}
            </T>
          </View>
          {!s.current && (
            <Button
              title="Sign out"
              variant="ghost"
              onPress={() => revoke.run(s.id)}
              accessibilityLabel={`Sign out ${s.device || 'device'}`}
            />
          )}
        </View>
      ))}
      {list.filter((s) => !s.current).length > 1 && (
        <Button
          title="Sign out all other devices"
          variant="secondary"
          loading={revoke.pending}
          onPress={() => revoke.run()}
          style={{ marginTop: SPACE(3) }}
        />
      )}

      <Card style={{ marginTop: SPACE(8) }}>
        <T variant="heading">Two-step verification</T>
        <T variant="muted" style={{ marginVertical: SPACE(2) }}>
          Set up an authenticator app or SMS codes on the website. They then work here too.
        </T>
        <Button
          title="Open on the website"
          variant="secondary"
          onPress={() => Linking.openURL(`${API_URL}/app/settings/security`)}
        />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  session: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACE(3),
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});

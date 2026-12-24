import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { verifyCodeSchema } from '@nine/shared';
import { Button, Callout, Input, Screen, T } from '../../components/ui';
import { api } from '../../api/client';
import { useAuth } from '../../auth/AuthProvider';
import { check, useSubmit } from '../../lib/useSubmit';
import { RADIUS, SPACE, useTheme } from '../../theme';

/** Shown after sign-up when the site asks customers to verify their email and/or phone. */
export default function Verify() {
  const { colors } = useTheme();
  const { user, setUser, signOut } = useAuth();
  const need = user?.verificationRequired || {};
  const kinds = ['email', 'phone'].filter((k) => need[k] && !user?.[`${k}Verified`]);
  const [kind, setKind] = useState(kinds[0] || 'email');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState({});

  const send = useSubmit(async () => {
    const r = await api(`/auth/verify/${kind}/send`, { method: 'POST' });
    setSent((s) => ({ ...s, [kind]: r?.destination || true }));
  });
  const confirm = useSubmit(async () => {
    const body = check(verifyCodeSchema, { code });
    const r = await api(`/auth/verify/${kind}`, { method: 'POST', body });
    setCode('');
    setUser(r.user);
  });
  const destination =
    typeof sent[kind] === 'string' ? sent[kind] : kind === 'email' ? user?.email : user?.phone;

  return (
    <Screen>
      <T variant="title">Verify your account</T>
      <T variant="muted" style={{ marginTop: SPACE(2), marginBottom: SPACE(6) }}>
        We need to confirm it’s really you before you can buy or fund your wallet.
      </T>
      {kinds.length > 1 && (
        <View
          accessibilityRole="tablist"
          style={{
            flexDirection: 'row',
            backgroundColor: colors.surface2,
            borderRadius: RADIUS.pill,
            padding: 4,
            marginBottom: SPACE(5),
          }}
        >
          {kinds.map((k) => (
            <Pressable
              key={k}
              accessibilityRole="tab"
              accessibilityState={{ selected: kind === k }}
              onPress={() => {
                setKind(k);
                setCode('');
              }}
              style={{
                flex: 1,
                paddingVertical: SPACE(2.5),
                borderRadius: RADIUS.pill,
                alignItems: 'center',
                backgroundColor: kind === k ? colors.primary : 'transparent',
              }}
            >
              <T style={{ fontWeight: '700' }} color={kind === k ? colors.onPrimary : colors.text}>
                {k === 'email' ? 'Email' : 'Phone'}
              </T>
            </Pressable>
          ))}
        </View>
      )}
      {(send.message || confirm.message) && (
        <Callout tone="danger">{send.message || confirm.message}</Callout>
      )}
      {sent[kind] ? (
        <>
          <Callout tone="success">{`We sent a 6-digit code to ${destination}.`}</Callout>
          <Input
            label="Verification code"
            value={code}
            onChangeText={(v) => {
              setCode(v);
              confirm.clearField('code');
            }}
            error={confirm.fields.code}
            keyboardType="number-pad"
            autoComplete="one-time-code"
            textContentType="oneTimeCode"
            maxLength={6}
            testID="verify-code"
          />
          <Button title="Verify" loading={confirm.pending} onPress={() => confirm.run()} />
          <Button
            title="Send a new code"
            variant="ghost"
            loading={send.pending}
            onPress={() => send.run()}
            style={{ marginTop: SPACE(2) }}
          />
        </>
      ) : (
        <>
          <T style={{ marginBottom: SPACE(5) }}>{`We’ll send a code to ${destination}.`}</T>
          <Button
            title={kind === 'email' ? 'Email me a code' : 'Text me a code'}
            loading={send.pending}
            onPress={() => send.run()}
            testID="verify-send"
          />
        </>
      )}
      <Button title="Sign out" variant="ghost" onPress={signOut} style={{ marginTop: SPACE(8) }} />
    </Screen>
  );
}

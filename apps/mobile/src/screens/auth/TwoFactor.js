import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { mfaVerifySchema } from '@nine/shared';
import { Button, Callout, Input, LinkText, Screen, T } from '../../components/ui';
import { api } from '../../api/client';
import { useAuth } from '../../auth/AuthProvider';
import { check, useSubmit } from '../../lib/useSubmit';
import { SPACE, useTheme } from '../../theme';

/** Second step of sign-in: authenticator, SMS or email code (or a recovery code). */
export default function TwoFactor({ route, navigation }) {
  const { colors } = useTheme();
  const { acceptSession } = useAuth();
  const [mfa, setMfa] = useState(route.params.mfa);
  const [code, setCode] = useState('');
  const [remember, setRemember] = useState(true);
  const [notice, setNotice] = useState(null);
  const submit = useSubmit(async () => {
    const body = check(mfaVerifySchema, { mfaToken: mfa.mfaToken, code, rememberDevice: remember });
    return acceptSession(await api('/auth/2fa/verify', { method: 'POST', body, auth: false }));
  });
  const resend = useSubmit(async () => {
    const r = await api('/auth/2fa/resend', {
      method: 'POST',
      body: { mfaToken: mfa.mfaToken },
      auth: false,
    });
    if (r?.mfaToken) setMfa((m) => ({ ...m, ...r }));
    setNotice('We sent you a new code.');
  });
  const where =
    mfa.method === 'totp'
      ? 'Enter the 6-digit code from your authenticator app.'
      : `Enter the 6-digit code we sent to ${mfa.destination || (mfa.method === 'sms' ? 'your phone' : 'your email')}.`;
  return (
    <Screen>
      <T variant="title">Two-step verification</T>
      <T variant="muted" style={{ marginTop: SPACE(2), marginBottom: SPACE(6) }}>
        {where}
      </T>
      {submit.message && <Callout tone="danger">{submit.message}</Callout>}
      {notice && !submit.message && <Callout tone="success">{notice}</Callout>}
      <Input
        label="Code"
        value={code}
        onChangeText={(v) => {
          setCode(v);
          submit.clearField('code');
        }}
        error={submit.fields.code}
        hint="Lost your device? Use one of your recovery codes."
        keyboardType={mfa.method === 'totp' ? 'default' : 'number-pad'}
        autoComplete="one-time-code"
        textContentType="oneTimeCode"
        autoCapitalize="none"
        maxLength={11}
        autoFocus
        testID="mfa-code"
      />
      <Pressable
        onPress={() => setRemember((r) => !r)}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: remember }}
        style={{ flexDirection: 'row', alignItems: 'center', marginBottom: SPACE(6) }}
      >
        <View
          style={{
            width: 22,
            height: 22,
            borderRadius: 6,
            borderWidth: 2,
            borderColor: remember ? colors.primary : colors.borderStrong,
            backgroundColor: remember ? colors.primary : 'transparent',
            marginRight: SPACE(3),
          }}
        />
        <T>Don’t ask again on this phone for 30 days</T>
      </Pressable>
      <Button title="Verify and sign in" loading={submit.pending} onPress={() => submit.run()} />
      {mfa.method !== 'totp' && (
        <Button
          title="Send a new code"
          variant="ghost"
          loading={resend.pending}
          onPress={() => resend.run()}
          style={{ marginTop: SPACE(3) }}
        />
      )}
      <T variant="muted" style={{ textAlign: 'center', marginTop: SPACE(6) }}>
        <LinkText onPress={() => navigation.goBack()}>Back to sign in</LinkText>
      </T>
    </Screen>
  );
}

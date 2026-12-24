import { useState } from 'react';
import { View } from 'react-native';
import { Lock, Mail } from '../../components/icons';
import { loginSchema } from '@nine/shared';
import { Button, Callout, Input, LinkText, Logo, Screen, T } from '../../components/ui';
import { api } from '../../api/client';
import { useAuth } from '../../auth/AuthProvider';
import { check, useSubmit } from '../../lib/useSubmit';
import { SPACE } from '../../theme';

export default function Login({ navigation }) {
  const { acceptSession } = useAuth();
  const [form, setForm] = useState({ identifier: '', password: '' });
  const submit = useSubmit(async () => {
    const body = check(loginSchema, { ...form, remember: true });
    let res;
    try {
      res = await api('/auth/login', { method: 'POST', body, auth: false });
    } catch (err) {
      // A customer from the old app: confirm the account by email code first.
      if (err.code === 'CLAIM_REQUIRED')
        return navigation.navigate('WelcomeBack', { identifier: form.identifier });
      throw err;
    }
    if (res.mfaRequired) return navigation.navigate('TwoFactor', { mfa: res });
    return acceptSession(res);
  });
  const set = (k) => (v) => {
    setForm((f) => ({ ...f, [k]: v }));
    submit.clearField(k);
  };
  const captcha =
    submit.error?.code === 'CAPTCHA_REQUIRED' || submit.error?.code === 'CAPTCHA_FAILED';
  return (
    <Screen>
      <Logo />
      <T variant="title" style={{ marginTop: SPACE(8) }}>
        Welcome back
      </T>
      <T variant="muted" style={{ marginTop: SPACE(2), marginBottom: SPACE(6) }}>
        Sign in to buy power, data, airtime and more.
      </T>
      {captcha ? (
        <Callout tone="warning" title="Extra check needed">
          Too many tries from this device. Please wait a few minutes, or sign in on the website.
        </Callout>
      ) : (
        submit.message && <Callout tone="danger">{submit.message}</Callout>
      )}
      <Input
        label="Email or phone number"
        icon={Mail}
        value={form.identifier}
        onChangeText={set('identifier')}
        error={submit.fields.identifier}
        autoCapitalize="none"
        autoComplete="username"
        textContentType="username"
        keyboardType="email-address"
        returnKeyType="next"
        testID="login-identifier"
      />
      <Input
        label="Password"
        icon={Lock}
        secure
        value={form.password}
        onChangeText={set('password')}
        error={submit.fields.password}
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={() => submit.run()}
        testID="login-password"
      />
      <View style={{ alignItems: 'flex-end', marginBottom: SPACE(5) }}>
        <LinkText onPress={() => navigation.navigate('ForgotPassword')}>Forgot password?</LinkText>
      </View>
      <Button
        title="Sign in"
        loading={submit.pending}
        onPress={() => submit.run()}
        testID="login-submit"
      />
      <T variant="muted" style={{ textAlign: 'center', marginTop: SPACE(8) }}>
        New to The Nine Energy?{' '}
        <LinkText onPress={() => navigation.replace('Signup')}>Create an account</LinkText>
      </T>
    </Screen>
  );
}

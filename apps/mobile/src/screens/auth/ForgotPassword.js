import { useState } from 'react';
import { Mail } from '../../components/icons';
import { forgotPasswordSchema } from '@nine/shared';
import { Button, Callout, Input, Screen, T } from '../../components/ui';
import { api } from '../../api/client';
import { check, useSubmit } from '../../lib/useSubmit';
import { SPACE } from '../../theme';

/** Sends the reset link. The link opens the website (or this app, once deep links are set up). */
export default function ForgotPassword({ navigation }) {
  const [email, setEmail] = useState('');
  const [done, setDone] = useState(false);
  const submit = useSubmit(async () => {
    const body = check(forgotPasswordSchema, { email });
    await api('/auth/password/forgot', { method: 'POST', body, auth: false });
    setDone(true);
  });
  return (
    <Screen>
      <T variant="title">Reset your password</T>
      <T variant="muted" style={{ marginTop: SPACE(2), marginBottom: SPACE(6) }}>
        Enter the email on your account and we’ll send you a link to choose a new password.
      </T>
      {done ? (
        <>
          <Callout tone="success" title="Check your email">
            If an account uses that address, a reset link is on its way.
          </Callout>
          <Button title="Back to sign in" onPress={() => navigation.navigate('Login')} />
        </>
      ) : (
        <>
          {submit.message && <Callout tone="danger">{submit.message}</Callout>}
          <Input
            label="Email"
            icon={Mail}
            value={email}
            onChangeText={(v) => {
              setEmail(v);
              submit.clearField('email');
            }}
            error={submit.fields.email}
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
          />
          <Button title="Send reset link" loading={submit.pending} onPress={() => submit.run()} />
        </>
      )}
    </Screen>
  );
}

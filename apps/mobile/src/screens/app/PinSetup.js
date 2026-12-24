import { useState } from 'react';
import { Lock } from '../../components/icons';
import { pinSchema, resetPinSchema, setPinSchema } from '@nine/shared';
import { Button, Callout, Input, Screen, T } from '../../components/ui';
import { api } from '../../api/client';
import { useAuth } from '../../auth/AuthProvider';
import { clearBiometricPin } from '../../auth/biometricPin';
import { check, useSubmit } from '../../lib/useSubmit';
import { SPACE } from '../../theme';

const digits = (v) => v.replace(/\D/g, '').slice(0, 4);

/**
 * Set a first transaction PIN (with the account password), or reset a forgotten one with a
 * code sent by SMS. Same endpoints as the website's Security page.
 */
export default function PinSetup({ navigation }) {
  const { user, refreshUser } = useAuth();
  const reset = Boolean(user?.hasPin);
  const [form, setForm] = useState({ pin: '', confirm: '', password: '', code: '' });
  const [sent, setSent] = useState(null);
  const set = (k) => (v) => {
    setForm((f) => ({ ...f, [k]: k === 'password' || k === 'code' ? v : digits(v) }));
    save.clearField(k);
  };

  const send = useSubmit(async () => {
    const r = await api('/account/pin/reset/send', { method: 'POST' });
    setSent(r.destination);
  });

  const save = useSubmit(async () => {
    const p = pinSchema.safeParse(form.pin);
    const problem = !p.success
      ? { pin: p.error.issues[0].message }
      : form.pin !== form.confirm
        ? { confirm: 'The PINs don’t match' }
        : null;
    if (problem) {
      const e = new Error('Please check the highlighted fields.');
      e.fields = problem;
      throw e;
    }
    if (reset) {
      const body = check(resetPinSchema, { code: form.code, pin: form.pin });
      await api('/account/pin/reset', { method: 'POST', body });
      await clearBiometricPin();
    } else {
      const body = check(setPinSchema, { pin: form.pin, password: form.password });
      await api('/account/pin', { method: 'POST', body });
    }
    await refreshUser();
    navigation.goBack();
  });
  const f = save.fields;

  return (
    <Screen edges={['left', 'right']}>
      <T variant="title">{reset ? 'Reset your PIN' : 'Set your transaction PIN'}</T>
      <T variant="muted" style={{ marginTop: SPACE(2), marginBottom: SPACE(6) }}>
        {reset
          ? 'We’ll text a code to your phone to confirm it’s you.'
          : 'You’ll use these 4 digits to confirm every payment.'}
      </T>
      {save.message && <Callout tone="danger">{save.message}</Callout>}
      {send.message && <Callout tone="danger">{send.message}</Callout>}
      {reset && !sent ? (
        <Button title="Text me a code" loading={send.pending} onPress={() => send.run()} />
      ) : (
        <>
          {reset && (
            <>
              <Callout tone="success">{`We sent a 6-digit code to ${sent}.`}</Callout>
              <Input
                label="Code"
                value={form.code}
                onChangeText={set('code')}
                error={f.code}
                keyboardType="number-pad"
                maxLength={6}
                autoComplete="one-time-code"
                textContentType="oneTimeCode"
              />
            </>
          )}
          <Input
            label="New PIN"
            value={form.pin}
            onChangeText={set('pin')}
            error={f.pin}
            secure
            keyboardType="number-pad"
            maxLength={4}
            hint="Avoid 1234 or the same digit four times."
            testID="pin-new"
          />
          <Input
            label="Confirm PIN"
            value={form.confirm}
            onChangeText={set('confirm')}
            error={f.confirm}
            secure
            keyboardType="number-pad"
            maxLength={4}
            testID="pin-confirm"
          />
          {!reset && (
            <Input
              label="Account password"
              icon={Lock}
              value={form.password}
              onChangeText={set('password')}
              error={f.password}
              secure
              autoComplete="current-password"
              testID="pin-password"
            />
          )}
          <Button
            title="Save PIN"
            loading={save.pending}
            onPress={() => save.run()}
            testID="pin-save"
          />
        </>
      )}
    </Screen>
  );
}

import { useEffect, useState } from 'react';
import { CLAIM_MESSAGE, claimConfirmSchema } from '@nine/shared';
import { Lock, Mail, Phone } from '../../components/icons';
import { Button, Callout, Input, LinkText, Screen, T } from '../../components/ui';
import Checkbox from '../../components/Checkbox';
import { api } from '../../api/client';
import { useAuth } from '../../auth/AuthProvider';
import { check, useSubmit } from '../../lib/useSubmit';
import { openWebsite } from '../../lib/website';
import { SPACE } from '../../theme';

/**
 * "Welcome back" for customers from the old app: a code to their email proves it's them,
 * then they choose a new password (and a phone number if we don't have a valid one).
 */
export default function WelcomeBack({ route, navigation }) {
  const { acceptSession } = useAuth();
  const [identifier, setIdentifier] = useState(route.params?.identifier || '');
  const [sent, setSent] = useState(null);
  const [left, setLeft] = useState(0);
  const [form, setForm] = useState({
    code: '',
    password: '',
    phone: '',
    acceptTerms: false,
  });
  useEffect(() => {
    if (left <= 0) return undefined;
    const t = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);

  const start = useSubmit(async () => {
    const r = await api('/auth/claim/start', {
      method: 'POST',
      body: { identifier: identifier.trim() },
      auth: false,
    });
    setSent(r);
    setLeft(r.resendIn || 60);
  });
  // Already have a code (e.g. an email that arrived late): skip straight to entering it.
  const haveCode = useSubmit(async () => {
    const r = await api('/auth/claim/start', {
      method: 'POST',
      body: { identifier: identifier.trim(), haveCode: true },
      auth: false,
    });
    setSent(r);
  });
  const confirm = useSubmit(async () => {
    const body = check(claimConfirmSchema, {
      identifier: identifier.trim(),
      code: form.code,
      password: form.password,
      acceptTerms: form.acceptTerms,
      remember: true,
      ...(sent.needsPhone ? { phone: form.phone } : {}),
    });
    if (sent.needsPhone && !form.phone.trim()) {
      const err = new Error('Enter your phone number.');
      err.fields = { phone: 'Enter your phone number' };
      throw err;
    }
    return acceptSession(await api('/auth/claim/confirm', { method: 'POST', body, auth: false }));
  });
  const set = (k) => (v) => {
    setForm((f) => ({ ...f, [k]: v }));
    confirm.clearField(k);
  };

  if (!sent) {
    return (
      <Screen>
        <T variant="title">Welcome back</T>
        <T variant="muted" style={{ marginTop: SPACE(2), marginBottom: SPACE(6) }}>
          {CLAIM_MESSAGE}
        </T>
        {(start.message || haveCode.message) && (
          <Callout tone="danger">{start.message || haveCode.message}</Callout>
        )}
        <Input
          label="Email or phone number"
          icon={Mail}
          value={identifier}
          onChangeText={setIdentifier}
          autoCapitalize="none"
          autoComplete="username"
          keyboardType="email-address"
          testID="claim-identifier"
        />
        <Button
          title="Email me a code"
          loading={start.pending}
          onPress={() => start.run()}
          testID="claim-start"
        />
        <Button
          title="I already have a code"
          variant="ghost"
          loading={haveCode.pending}
          disabled={identifier.trim().length < 3}
          onPress={() => haveCode.run()}
          style={{ marginTop: SPACE(3) }}
          testID="claim-have-code"
        />
        <T variant="muted" style={{ textAlign: 'center', marginTop: SPACE(8) }}>
          Already set a new password?{' '}
          <LinkText onPress={() => navigation.replace('Login')}>Sign in</LinkText>
        </T>
      </Screen>
    );
  }

  const f = confirm.fields;
  return (
    <Screen>
      <T variant="title">Confirm it’s you</T>
      <T variant="muted" style={{ marginTop: SPACE(2), marginBottom: SPACE(6) }}>
        {`We sent a 6-digit code to ${sent.email}${sent.phone ? ` and ${sent.phone}` : ''}. Enter it below and choose a new password.`}
      </T>
      {(confirm.message || start.message) && (
        <Callout tone="danger">{confirm.message || start.message}</Callout>
      )}
      <Input
        label="Code"
        value={form.code}
        onChangeText={(v) => set('code')(v.replace(/\D/g, '').slice(0, 6))}
        error={f.code}
        keyboardType="number-pad"
        autoComplete="one-time-code"
        textContentType="oneTimeCode"
        maxLength={6}
        testID="claim-code"
      />
      {sent.needsPhone && (
        <Input
          label="Phone number"
          icon={Phone}
          value={form.phone}
          onChangeText={set('phone')}
          error={f.phone}
          placeholder="0801 234 5678"
          keyboardType="phone-pad"
          autoComplete="tel"
          textContentType="telephoneNumber"
          hint="We don’t have a valid phone number for you yet."
          testID="claim-phone"
        />
      )}
      <Input
        label="New password"
        icon={Lock}
        secure
        value={form.password}
        onChangeText={set('password')}
        error={f.password}
        autoComplete="new-password"
        textContentType="newPassword"
        hint="At least 8 characters, with a letter and a number."
        testID="claim-password"
      />
      <Checkbox
        checked={form.acceptTerms}
        onChange={(v) => set('acceptTerms')(v)}
        error={f.acceptTerms}
        label="I agree to the Terms of Service and Privacy Policy"
        testID="claim-terms"
      >
        <T>
          I agree to the <LinkText onPress={() => openWebsite('/terms')}>Terms of Service</LinkText>{' '}
          and <LinkText onPress={() => openWebsite('/privacy')}>Privacy Policy</LinkText>.
        </T>
      </Checkbox>
      <Button
        title="Confirm and continue"
        loading={confirm.pending}
        onPress={() => confirm.run()}
        testID="claim-submit"
      />
      <Button
        title={left > 0 ? `Resend code in ${left}s` : 'Resend code'}
        variant="ghost"
        disabled={left > 0}
        loading={start.pending}
        onPress={() => start.run()}
        style={{ marginTop: SPACE(3) }}
      />
    </Screen>
  );
}

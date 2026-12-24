import { useState } from 'react';
import { View } from 'react-native';
import { Gift, Lock, Mail, Phone, User } from '../../components/icons';
import { signupSchema } from '@nine/shared';
import { Button, Callout, Input, LinkText, Screen, T } from '../../components/ui';
import Checkbox from '../../components/Checkbox';
import { api } from '../../api/client';
import { useAuth } from '../../auth/AuthProvider';
import { check, useSubmit } from '../../lib/useSubmit';
import { SPACE } from '../../theme';
import { openWebsite } from '../../lib/website';

export default function Signup({ navigation, route }) {
  const { acceptSession } = useAuth();
  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    password: '',
    referralCode: (route.params?.ref || '').toUpperCase().slice(0, 16),
    acceptTerms: false,
  });
  const submit = useSubmit(async () => {
    const body = check(signupSchema, form);
    try {
      return acceptSession(await api('/auth/signup', { method: 'POST', body, auth: false }));
    } catch (err) {
      // Already a customer on the old app: "Welcome back" instead of "email taken".
      if (err.code === 'CLAIM_REQUIRED')
        return navigation.replace('WelcomeBack', { identifier: form.email });
      throw err;
    }
  });
  const set = (k) => (v) => {
    setForm((f) => ({ ...f, [k]: v }));
    submit.clearField(k);
  };
  const f = submit.fields;
  return (
    <Screen>
      <T variant="title">Create your account</T>
      <T variant="muted" style={{ marginTop: SPACE(2), marginBottom: SPACE(6) }}>
        It takes less than a minute.
      </T>
      {submit.message && <Callout tone="danger">{submit.message}</Callout>}
      <View style={{ flexDirection: 'row', gap: SPACE(3) }}>
        <Input
          style={{ flex: 1 }}
          label="First name"
          icon={User}
          value={form.firstName}
          onChangeText={set('firstName')}
          error={f.firstName}
          autoComplete="name-given"
          textContentType="givenName"
          required
        />
        <Input
          style={{ flex: 1 }}
          label="Last name"
          value={form.lastName}
          onChangeText={set('lastName')}
          error={f.lastName}
          autoComplete="name-family"
          textContentType="familyName"
          required
        />
      </View>
      <Input
        label="Email"
        icon={Mail}
        value={form.email}
        onChangeText={set('email')}
        error={f.email}
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        textContentType="emailAddress"
        required
      />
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
        hint="Nigerian mobile number, for receipts and account security."
        required
      />
      <Input
        label="Password"
        icon={Lock}
        secure
        value={form.password}
        onChangeText={set('password')}
        error={f.password}
        autoComplete="new-password"
        textContentType="newPassword"
        hint="At least 8 characters, with a letter and a number."
        required
        testID="signup-password"
      />
      <Input
        label="Referral code (optional)"
        icon={Gift}
        value={form.referralCode}
        onChangeText={(v) => set('referralCode')(v.toUpperCase())}
        error={f.referralCode}
        autoCapitalize="characters"
      />
      <Checkbox
        checked={form.acceptTerms}
        onChange={(v) => set('acceptTerms')(v)}
        error={f.acceptTerms}
        label="I agree to the Terms of Service and Privacy Policy"
        testID="signup-terms"
      >
        <T>
          I agree to the <LinkText onPress={() => openWebsite('/terms')}>Terms of Service</LinkText>{' '}
          and <LinkText onPress={() => openWebsite('/privacy')}>Privacy Policy</LinkText>.
        </T>
      </Checkbox>
      <Button
        title="Create account"
        loading={submit.pending}
        onPress={() => submit.run()}
        testID="signup-submit"
      />
      <T variant="muted" style={{ textAlign: 'center', marginTop: SPACE(8) }}>
        Already have an account?{' '}
        <LinkText onPress={() => navigation.replace('Login')}>Sign in</LinkText>
      </T>
    </Screen>
  );
}

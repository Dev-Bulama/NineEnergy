import { useState } from 'react';
import { Alert, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Button, Callout, Card, Input, Loading, Screen, T } from '../../components/ui';
import { api } from '../../api/client';
import { useAuth } from '../../auth/AuthProvider';
import { useSubmit } from '../../lib/useSubmit';
import { SPACE, useTheme } from '../../theme';

export default function Profile() {
  const { colors } = useTheme();
  const { refreshUser } = useAuth();
  const q = useQuery({ queryKey: ['profile'], queryFn: () => api('/profile') });
  if (q.isPending) return <Loading />;
  if (q.isError)
    return (
      <Screen edges={['left', 'right']}>
        <Callout tone="danger">{q.error.message}</Callout>
      </Screen>
    );
  return (
    <ProfileForm data={q.data} refetch={q.refetch} refreshUser={refreshUser} colors={colors} />
  );
}

function ProfileForm({ data, refetch, refreshUser, colors }) {
  const { user, profile } = data;
  const locked = user.kycTier >= 2;
  const [form, setForm] = useState({
    firstName: user.firstName || '',
    lastName: user.lastName || '',
    address: profile.address || '',
    city: profile.city || '',
    state: profile.state || '',
  });
  const [saved, setSaved] = useState(false);
  const set = (k) => (v) => {
    setForm((f) => ({ ...f, [k]: v }));
    setSaved(false);
    save.clearField(k);
  };
  const save = useSubmit(async () => {
    const body = { address: form.address, city: form.city, state: form.state };
    if (!locked) Object.assign(body, { firstName: form.firstName, lastName: form.lastName });
    await api('/profile', { method: 'PATCH', body });
    await refreshUser();
    refetch();
    setSaved(true);
  });

  const [password, setPassword] = useState('');
  const [reason, setReason] = useState('');
  const [deleting, setDeleting] = useState(false);
  const del = useSubmit(async () => {
    await api('/account/deletion', {
      method: 'POST',
      body: { password, reason: reason.trim() || undefined },
    });
    setPassword('');
    setDeleting(false);
    await refreshUser();
    refetch();
  });
  const cancelDel = useSubmit(async () => {
    await api('/account/deletion', { method: 'DELETE' });
    await refreshUser();
    refetch();
  });
  const f = save.fields;

  return (
    <Screen edges={['left', 'right']}>
      <T variant="title">Profile</T>
      <T variant="muted" style={{ marginBottom: SPACE(5) }}>
        {`${user.email}${user.phone ? ` · ${user.phone}` : ''}`}
      </T>
      {saved && <Callout tone="success">Saved.</Callout>}
      {save.message && <Callout tone="danger">{save.message}</Callout>}
      <Input
        label="First name"
        value={form.firstName}
        onChangeText={set('firstName')}
        error={f.firstName}
        editable={!locked}
      />
      <Input
        label="Last name"
        value={form.lastName}
        onChangeText={set('lastName')}
        error={f.lastName}
        editable={!locked}
        hint={
          locked
            ? 'Your name was verified with your BVN/NIN. Contact support to change it.'
            : undefined
        }
      />
      <Input label="Address" value={form.address} onChangeText={set('address')} error={f.address} />
      <Input label="City" value={form.city} onChangeText={set('city')} error={f.city} />
      <Input label="State" value={form.state} onChangeText={set('state')} error={f.state} />
      <Button
        title="Save changes"
        loading={save.pending}
        onPress={() => save.run()}
        testID="profile-save"
      />
      <T variant="small" style={{ marginTop: SPACE(3) }}>
        To change your email or phone number, contact support.
      </T>

      <Card style={{ marginTop: SPACE(8), borderColor: colors.danger }}>
        <T variant="heading">Delete account</T>
        {user.deletionRequestedAt ? (
          <>
            <Callout tone="warning" style={{ marginTop: SPACE(3) }}>
              You’ve asked us to delete your account. Our team will contact you within 30 days to
              settle any wallet balance. You can cancel until then.
            </Callout>
            {cancelDel.message && <Callout tone="danger">{cancelDel.message}</Callout>}
            <Button
              title="Cancel deletion request"
              variant="secondary"
              loading={cancelDel.pending}
              onPress={() => cancelDel.run()}
            />
          </>
        ) : deleting ? (
          <View style={{ marginTop: SPACE(3) }}>
            <T variant="muted" style={{ marginBottom: SPACE(3) }}>
              We’ll close your account and delete your personal data, except records the law
              requires us to keep. Any wallet balance is refunded first.
            </T>
            {del.message && <Callout tone="danger">{del.message}</Callout>}
            <Input
              label="Reason (optional)"
              value={reason}
              onChangeText={setReason}
              maxLength={500}
            />
            <Input
              label="Your password"
              secure
              value={password}
              onChangeText={setPassword}
              error={del.fields.password}
              autoComplete="current-password"
              testID="delete-password"
            />
            <Button
              title="Request deletion"
              variant="danger"
              disabled={!password}
              loading={del.pending}
              testID="delete-confirm"
              onPress={() =>
                Alert.alert(
                  'Delete your account?',
                  'This can’t be undone once our team completes it.',
                  [
                    { text: 'Keep account', style: 'cancel' },
                    { text: 'Delete', style: 'destructive', onPress: () => del.run() },
                  ],
                )
              }
            />
            <Button
              title="Never mind"
              variant="ghost"
              onPress={() => setDeleting(false)}
              style={{ marginTop: SPACE(2) }}
            />
          </View>
        ) : (
          <>
            <T variant="muted" style={{ marginVertical: SPACE(3) }}>
              Close your account and remove your data.
            </T>
            <Button
              title="Delete my account"
              variant="secondary"
              onPress={() => setDeleting(true)}
              testID="delete-start"
            />
          </>
        )}
      </Card>
    </Screen>
  );
}

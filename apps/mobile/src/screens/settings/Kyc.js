import { useState } from 'react';
import { Linking, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { formatNaira } from '@nine/shared';
import { BadgeCheck } from '../../components/icons';
import { Button, Callout, Card, Input, Loading, Screen, T } from '../../components/ui';
import Chips from '../../components/Chips';
import { api } from '../../api/client';
import { useAuth } from '../../auth/AuthProvider';
import { API_URL } from '../../config';
import { useSubmit } from '../../lib/useSubmit';
import { SPACE, useTheme } from '../../theme';

const naira = (k) => (k == null ? 'No limit' : formatNaira(k).replace('.00', ''));

/** Accepts DD/MM/YYYY as typed by people; the API wants YYYY-MM-DD. */
export function toIsoDate(text) {
  const m = String(text)
    .trim()
    .match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCDate() !== d || dt.getUTCMonth() !== mo - 1 || y < 1900 || dt > new Date())
    return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export default function Kyc() {
  const { colors } = useTheme();
  const { refreshUser } = useAuth();
  const q = useQuery({ queryKey: ['kyc'], queryFn: () => api('/kyc') });
  const [form, setForm] = useState({ idType: 'bvn', idNumber: '', dob: '' });
  const set = (k) => (v) => {
    setForm((f) => ({ ...f, [k]: v }));
    submit.clearField(k === 'dob' ? 'dateOfBirth' : k);
  };
  const submit = useSubmit(async () => {
    const dateOfBirth = toIsoDate(form.dob);
    const fields = {};
    if (!/^\d{11}$/.test(form.idNumber)) fields.idNumber = 'Enter the 11-digit number';
    if (!dateOfBirth) fields.dateOfBirth = 'Use DD/MM/YYYY';
    if (Object.keys(fields).length) {
      const e = new Error('Please check the highlighted fields.');
      e.fields = fields;
      throw e;
    }
    await api('/kyc/tier2', {
      method: 'POST',
      body: { idType: form.idType, idNumber: form.idNumber, dateOfBirth },
    });
    await refreshUser();
    q.refetch();
  });

  if (q.isPending) return <Loading />;
  if (q.isError)
    return (
      <Screen edges={['left', 'right']}>
        <Callout tone="danger">{q.error.message}</Callout>
      </Screen>
    );
  const k = q.data;
  const t3pending = k.tier3?.status === 'pending';
  return (
    <Screen edges={['left', 'right']} refreshing={q.isRefetching} onRefresh={q.refetch}>
      <T variant="title">Verification</T>
      <T variant="muted" style={{ marginBottom: SPACE(5) }}>
        Higher tiers let you spend and keep more.
      </T>
      {k.tiers.map((t) => {
        const current = t.tier === k.tier;
        const reached = t.tier <= k.tier;
        return (
          <Card
            key={t.tier}
            style={{
              marginBottom: SPACE(3),
              borderColor: current ? colors.primary : colors.border,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <T variant="heading" style={{ flex: 1 }}>
                {t.label}
              </T>
              {reached && (
                <BadgeCheck size={22} color={colors.success} accessibilityLabel="Reached" />
              )}
            </View>
            <T variant="muted">{t.requirement}</T>
            <T variant="small" style={{ marginTop: SPACE(2) }}>
              {`Daily spend ${naira(t.dailyLimit)} · Balance ${naira(t.maxBalance)}`}
            </T>
            {current && (
              <T
                variant="small"
                color={colors.primaryInk}
                style={{ fontWeight: '700', marginTop: SPACE(1) }}
              >
                Your current tier
              </T>
            )}
          </Card>
        );
      })}

      {k.tier < 2 && (
        <Card style={{ marginTop: SPACE(4) }}>
          <T variant="heading" style={{ marginBottom: SPACE(3) }}>
            Verify with BVN or NIN
          </T>
          {k.tier2?.status === 'failed' && k.tier2.message && (
            <Callout tone="warning">{k.tier2.message}</Callout>
          )}
          {submit.message && <Callout tone="danger">{submit.message}</Callout>}
          <Chips
            label="ID type"
            items={[
              { value: 'bvn', label: 'BVN' },
              { value: 'nin', label: 'NIN' },
            ]}
            value={form.idType}
            onChange={set('idType')}
          />
          <Input
            style={{ marginTop: SPACE(3) }}
            label={`${form.idType.toUpperCase()} number`}
            keyboardType="number-pad"
            maxLength={11}
            value={form.idNumber}
            onChangeText={(v) => set('idNumber')(v.replace(/\D/g, ''))}
            error={submit.fields.idNumber}
            testID="kyc-id"
          />
          <Input
            label="Date of birth"
            placeholder="DD/MM/YYYY"
            keyboardType="numbers-and-punctuation"
            value={form.dob}
            onChangeText={set('dob')}
            error={submit.fields.dateOfBirth}
            testID="kyc-dob"
          />
          <T variant="small" style={{ marginBottom: SPACE(3) }}>
            Your name must match the one on your account. We only keep the last 4 digits.
          </T>
          <Button
            title="Verify"
            loading={submit.pending}
            onPress={() => submit.run()}
            testID="kyc-submit"
          />
        </Card>
      )}

      {k.tier === 2 && (
        <Card style={{ marginTop: SPACE(4) }}>
          <T variant="heading">Tier 3</T>
          {t3pending ? (
            <Callout tone="info" style={{ marginTop: SPACE(3), marginBottom: 0 }}>
              We’re reviewing your documents. This usually takes a day.
            </Callout>
          ) : (
            <>
              {k.tier3?.status === 'rejected' && k.tier3.message && (
                <Callout tone="warning" style={{ marginTop: SPACE(3) }}>
                  {k.tier3.message}
                </Callout>
              )}
              <T variant="muted" style={{ marginVertical: SPACE(2) }}>
                Upload your address and a photo ID on the website to remove your limits.
              </T>
              <Button
                title="Continue on the website"
                variant="secondary"
                onPress={() => Linking.openURL(`${API_URL}/app/settings/verification`)}
              />
            </>
          )}
        </Card>
      )}
    </Screen>
  );
}

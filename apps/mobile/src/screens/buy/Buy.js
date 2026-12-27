import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  detectNetwork,
  formatNaira,
  prefixTyped,
  serviceForNetwork,
  serviceNetwork,
} from '@nine/shared';
import { BadgeCheck, Hash, Phone, Radar, Tag } from '../../components/icons';
import { Button, Callout, Card, Input, LinkText, Loading, Screen, T } from '../../components/ui';
import Chips from '../../components/Chips';
import Select from '../../components/Select';
import Checkbox from '../../components/Checkbox';
import PayPinSheet, { isPinError } from '../../components/PayPinSheet';
import { api } from '../../api/client';
import { useAuth } from '../../auth/AuthProvider';
import { API_URL } from '../../config';
import {
  BRAND_COLORS,
  HEADER,
  localPhone,
  PRESETS,
  toKobo,
  useCatalogue,
  VERIFY_LABEL,
} from '../../lib/catalogue';
import { useSubmit } from '../../lib/useSubmit';
import { useDebounced } from '../../lib/useDebounced';
import { RADIUS, SPACE, useTheme } from '../../theme';

function ProviderMark({ service, size = 40 }) {
  const [bg, fg] = BRAND_COLORS[service.code] || ['#262626', '#FFFFFF'];
  if (service.image)
    return (
      <Image
        source={{ uri: `${API_URL}${service.image}` }}
        style={{ width: size, height: size, borderRadius: size / 2 }}
        accessibilityIgnoresInvertColors
      />
    );
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: bg,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <T style={{ color: fg, fontWeight: '800', fontSize: size * 0.32 }}>
        {service.shortName.slice(0, 3).toUpperCase()}
      </T>
    </View>
  );
}

// Phone-number services whose network we can guess from the number's prefix.
const DETECT_CATEGORIES = new Set(['airtime', 'data']);

/** What the number says about its network, under the phone field. Read out as it changes. */
function NetworkHint({ typed, detected, unknown, selected, matches, available, pick }) {
  const { colors } = useTheme();
  let body = null;
  if (detected && !available)
    body = (
      <T variant="small">{`${detected.name} number. ${detected.name} isn’t available here right now.`}</T>
    );
  else if (detected && matches) {
    const [bg, fg] = BRAND_COLORS[selected.code] || ['#262626', '#FFFFFF'];
    body = (
      <View style={styles.hintRow} testID="network-detected">
        <View style={[styles.hintDot, { backgroundColor: bg }]}>
          <T style={{ color: fg, fontSize: 10, fontWeight: '800' }}>{detected.name.slice(0, 1)}</T>
        </View>
        <T variant="small" color={colors.success} style={{ flex: 1 }}>
          <T variant="small" color={colors.success} style={{ fontWeight: '800' }}>
            {detected.name}
          </T>
          {` number detected. We’ve selected ${selected.shortName} for you.`}
        </T>
      </View>
    );
  } else if (detected)
    body = (
      <T variant="small">
        {`This looks like a ${detected.name} number. Ported to ${selected.shortName}? Keep it, or `}
        <LinkText onPress={() => pick(available.code)}>{`use ${detected.name}`}</LinkText>.
      </T>
    );
  else if (unknown)
    body = <T variant="small">We couldn’t tell the network from this number. Choose it below.</T>;
  else if (typed > 0)
    body = (
      <View style={styles.hintRow} testID="network-detecting">
        <Radar size={16} color={colors.primary} />
        <T variant="small">Detecting network…</T>
      </View>
    );
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{ minHeight: 20, marginTop: -SPACE(2), marginBottom: SPACE(4) }}
    >
      {body}
    </View>
  );
}

/** Network / provider picker: one tile per service in the category. */
function Providers({ services, value, onChange, label = 'Provider', autoSelected }) {
  const { colors } = useTheme();
  if (services.length < 2) return null;
  return (
    <View style={{ marginBottom: SPACE(5) }}>
      <View style={styles.hintRow}>
        <T variant="label">{label}</T>
        {autoSelected && (
          <T
            variant="small"
            color={colors.success}
            style={[styles.badge, { backgroundColor: `${colors.success}22` }]}
          >
            Auto-selected
          </T>
        )}
      </View>
      <View style={styles.providers} accessibilityRole="radiogroup">
        {services.map((s) => {
          const on = s.code === value;
          return (
            <Pressable
              key={s.code}
              onPress={() => onChange(s.code)}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={s.shortName}
              style={[
                styles.provider,
                {
                  borderColor: on ? colors.primary : colors.border,
                  backgroundColor: colors.surface1,
                },
              ]}
            >
              <ProviderMark service={s} />
              <T
                variant="small"
                color={colors.text}
                numberOfLines={1}
                style={{ marginTop: SPACE(1.5), fontWeight: on ? '700' : '500' }}
              >
                {s.shortName}
              </T>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export default function Buy({ route, navigation }) {
  const catalogue = useCatalogue();
  const slug = route.params?.category;
  const category = catalogue.data?.categories.find((c) => c.slug === slug);
  const [code, setCode] = useState(route.params?.service || null);
  if (catalogue.isPending) return <Loading />;
  if (catalogue.isError)
    return (
      <Screen edges={['left', 'right']}>
        <Callout tone="danger">{catalogue.error.message}</Callout>
        <Button title="Try again" onPress={() => catalogue.refetch()} />
      </Screen>
    );
  if (!category)
    return (
      <Screen edges={['left', 'right']}>
        <T variant="title">Service unavailable</T>
        <T variant="muted" style={{ marginVertical: SPACE(3) }}>
          This service isn’t available right now.
        </T>
        <Button
          title="See all services"
          variant="secondary"
          onPress={() => navigation.replace('Services')}
        />
      </Screen>
    );
  const service = category.services.find((s) => s.code === code) || category.services[0];
  return (
    <BuyForm
      key={category.slug}
      category={category}
      service={service}
      onServiceChange={setCode}
      initial={{
        beneficiary: route.params?.beneficiary || '',
        variation: route.params?.variation || '',
        amount: Number(route.params?.amount) || null,
      }}
      navigation={navigation}
    />
  );
}

function BuyForm({ category, service, onServiceChange, initial, navigation }) {
  const { colors } = useTheme();
  const qc = useQueryClient();
  const { user } = useAuth();
  const fields = useMemo(
    () => Object.fromEntries(service.fields.map((f) => [f.key, f])),
    [service.fields],
  );
  const presets = PRESETS[category.slug] || [];
  const onlyVariation =
    fields.variation?.required && service.variations.length === 1 ? service.variations[0].code : '';

  const [values, setValues] = useState(() => ({
    beneficiary: initial.beneficiary,
    variation: initial.variation || onlyVariation,
    amount: initial.amount,
    phone: '',
    subscriptionType: fields.subscription_type ? 'change' : undefined,
    quantity: fields.quantity ? 1 : undefined,
  }));
  const [other, setOther] = useState(
    initial.amount && !presets.includes(initial.amount) ? String(initial.amount / 100) : '',
  );
  const [verification, setVerification] = useState(null);
  const [save, setSave] = useState(false);
  const [promoInput, setPromoInput] = useState('');
  const [promoCode, setPromoCode] = useState('');
  const [promoError, setPromoError] = useState(null);
  const [payOpen, setPayOpen] = useState(false);

  // A different provider has its own plans and verification; what was typed stays.
  useEffect(() => {
    setVerification(null);
    setValues((v) => ({
      ...v,
      variation:
        onlyVariation ||
        (service.variations.some((x) => x.code === v.variation) ? v.variation : ''),
    }));
  }, [service.code]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k, v) => {
    setValues((s) => ({ ...s, [k]: v }));
    submit.clearField(k);
    if (k === 'beneficiary' || (k === 'variation' && service.verify === 'meter'))
      setVerification(null);
  };

  const variation = service.variations.find((v) => v.code === values.variation);
  const renew = values.subscriptionType === 'renew';
  const fixed = Boolean(variation?.fixedPrice) && !renew;

  // Network from the number: picked for the customer each time the prefix points somewhere
  // new. A network they choose by hand (a ported number) stays until the prefix changes.
  const detects =
    DETECT_CATEGORIES.has(category.slug) &&
    fields.beneficiary?.type === 'phone' &&
    category.services.length > 1;
  const detected = detects ? detectNetwork(values.beneficiary) : null;
  const lastDetected = useRef(detected?.network || null);
  useEffect(() => {
    const network = detected?.network || null;
    if (network === lastDetected.current) return;
    lastDetected.current = network;
    const match = network && serviceForNetwork(category.services, network);
    if (match && match.code !== service.code) onServiceChange(match.code);
  }, [detected?.network]); // eslint-disable-line react-hooks/exhaustive-deps
  const detection = detects
    ? {
        typed: values.beneficiary.replace(/\D/g, '').length,
        detected,
        unknown: !detected && prefixTyped(values.beneficiary),
        selected: service,
        matches: Boolean(detected) && serviceNetwork(service.code) === detected.network,
        available: detected ? serviceForNetwork(category.services, detected.network) : null,
        pick: onServiceChange,
      }
    : null;

  const saved = useQuery({
    queryKey: ['beneficiaries', service.code],
    queryFn: () => api(`/beneficiaries?service=${service.code}`),
  });
  const beneficiaries = saved.data?.items || saved.data?.beneficiaries || [];

  const verify = useSubmit(async () => {
    const r = await api('/purchases/verify', {
      method: 'POST',
      body: {
        service: service.code,
        beneficiary: values.beneficiary,
        variation: values.variation || undefined,
      },
    });
    setVerification(r.verification);
    return r.verification;
  });

  const quoteInput = useDebounced({
    service: service.code,
    variation: renew ? undefined : values.variation || undefined,
    amount: fixed || renew ? undefined : values.amount || undefined,
    quantity: values.quantity,
    subscriptionType: values.subscriptionType,
    beneficiary: renew ? values.beneficiary : undefined,
    promoCode: promoCode || undefined,
  });
  // Judged on the debounced input the quote is sent with, so it never goes out half-filled.
  const qFixed = Boolean(
    service.variations.find((v) => v.code === quoteInput.variation)?.fixedPrice,
  );
  const qRenew = quoteInput.subscriptionType === 'renew';
  const quotable =
    quoteInput.service === service.code &&
    (qRenew ? Boolean(verification?.renewalAmount) : qFixed || Boolean(quoteInput.amount)) &&
    (!fields.variation?.required || qRenew || Boolean(quoteInput.variation));
  const quote = useQuery({
    queryKey: ['quote', quoteInput],
    queryFn: () => api('/purchases/quote', { method: 'POST', body: quoteInput }),
    enabled: quotable,
    retry: false,
    staleTime: 15_000,
  });
  // A refused promo code doesn't block the order: drop it and say why.
  const promoRefused =
    quoteInput.promoCode === promoCode ? quote.error?.fields?.promoCode : undefined;
  useEffect(() => {
    if (promoRefused && promoCode) {
      setPromoError(promoRefused);
      setPromoCode('');
    }
  }, [promoRefused, promoCode]);

  const q = quotable ? quote.data?.quote : null;
  const balance = quote.data?.balance ?? qc.getQueryData(['dashboard'])?.balance ?? null;
  const total = q?.total ?? null;
  const insufficient = total != null && balance != null && total > balance;

  const submit = useSubmit(async ({ pin, key }) => {
    const r = await api('/purchases', {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      // The server waits up to 45 s for the provider; don't give up before it does.
      timeout: 60_000,
      body: {
        service: service.code,
        variation: renew ? undefined : values.variation || undefined,
        beneficiary: values.beneficiary.trim(),
        amount: fixed || renew ? undefined : values.amount || undefined,
        phone: values.phone || undefined,
        quantity: values.quantity,
        subscriptionType: values.subscriptionType,
        saveBeneficiary: save || undefined,
        promoCode: q?.promo?.code || undefined,
        pin,
      },
    });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
    qc.invalidateQueries({ queryKey: ['transactions'] });
    qc.invalidateQueries({ queryKey: ['beneficiaries'] });
    setPayOpen(false);
    navigation.replace('Transaction', { reference: r.transaction.reference, fresh: true });
    return r;
  });

  const needsVerify = service.verify !== 'none' && !verification?.ok;
  const ready =
    values.beneficiary &&
    (!fields.variation?.required || values.variation) &&
    (renew ? verification?.renewalAmount : fixed || values.amount);
  const onContinue = () => {
    if (needsVerify && values.beneficiary) return verify.run();
    if (ready && !insufficient && total != null) setPayOpen(true);
    return undefined;
  };
  const fieldError = (k) => submit.fields[k === 'subscription_type' ? 'subscriptionType' : k];
  const formError =
    submit.error &&
    !Object.values(submit.fields).some(Boolean) &&
    !isPinError(submit.error) &&
    !payOpen
      ? submit.error.message
      : null;

  const renderField = (f) => {
    switch (f.type) {
      case 'phone':
      case 'meter':
      case 'smartcard':
      case 'text': {
        if (f.key === 'phone')
          return (
            <Input
              key={f.key}
              label={f.label}
              keyboardType="phone-pad"
              autoComplete="tel"
              placeholder={
                user?.phone ? `Defaults to ${localPhone(user.phone)}` : f.placeholder || undefined
              }
              hint={f.help || undefined}
              value={values.phone}
              onChangeText={(v) => set('phone', v)}
              error={fieldError('phone')}
            />
          );
        return (
          <View key={f.key}>
            <Input
              label={f.label}
              required
              icon={f.type === 'phone' ? Phone : Hash}
              keyboardType={
                f.type === 'text' ? 'default' : f.type === 'phone' ? 'phone-pad' : 'number-pad'
              }
              autoComplete={f.type === 'phone' ? 'tel' : 'off'}
              placeholder={f.placeholder || undefined}
              hint={verify.error || fieldError('beneficiary') ? undefined : f.help || undefined}
              value={values.beneficiary}
              onChangeText={(v) => set('beneficiary', v)}
              error={
                fieldError('beneficiary') || verify.fields.beneficiary || verify.error?.message
              }
              testID="buy-beneficiary"
            />
            {beneficiaries.length > 0 && (
              <Chips
                label="Saved"
                scroll
                style={{ marginTop: -SPACE(2), marginBottom: SPACE(5) }}
                value={values.beneficiary}
                onChange={(b) => {
                  const hit = beneficiaries.find((x) => x.beneficiary === b);
                  set('beneficiary', b);
                  if (hit?.variation) set('variation', hit.variation);
                }}
                items={beneficiaries.slice(0, 6).map((b) => ({
                  value: b.beneficiary,
                  label: b.nickname ? `${b.nickname} · ${b.beneficiary}` : b.beneficiary,
                }))}
              />
            )}
            {detection && <NetworkHint {...detection} />}
            {detection && (
              <Providers
                label="Network"
                services={category.services}
                value={service.code}
                onChange={onServiceChange}
                autoSelected={detection.matches}
              />
            )}
          </View>
        );
      }
      case 'amount':
        return (
          <View key={f.key} style={{ marginBottom: SPACE(2) }}>
            {presets.length > 0 && (
              <>
                <T variant="label">Select amount</T>
                <Chips
                  label="Amount"
                  value={other ? 'other' : values.amount}
                  onChange={(a) => {
                    if (a === 'other') {
                      setOther(values.amount ? String(values.amount / 100) : ' ');
                      return;
                    }
                    setOther('');
                    set('amount', a);
                  }}
                  items={[
                    ...presets.map((a) => ({ value: a, label: formatNaira(a).replace('.00', '') })),
                    { value: 'other', label: 'Other' },
                  ]}
                />
              </>
            )}
            {(other || presets.length === 0) && (
              <Input
                style={{ marginTop: SPACE(3) }}
                label={presets.length ? 'Enter amount (₦)' : `${f.label} (₦)`}
                keyboardType="decimal-pad"
                value={other.trim()}
                placeholder={`Min ${formatNaira(service.minAmount).replace('.00', '')}`}
                onChangeText={(v) => {
                  setOther(v || ' ');
                  set('amount', toKobo(v));
                }}
                error={fieldError('amount')}
                hint={
                  verification?.minimumAmount
                    ? `Minimum for this meter: ${formatNaira(verification.minimumAmount)}`
                    : undefined
                }
                testID="buy-amount"
              />
            )}
            {fieldError('amount') && !other && presets.length > 0 && (
              <T variant="small" color={colors.danger}>
                {fieldError('amount')}
              </T>
            )}
          </View>
        );
      case 'variation':
        if (renew) return null;
        return (
          <Select
            key={f.key}
            label={f.label}
            required={f.required}
            placeholder={`Choose ${f.label.toLowerCase()}`}
            value={values.variation}
            onChange={(v) => set('variation', v)}
            error={fieldError('variation')}
            testID="buy-variation"
            options={service.variations.map((v) => ({
              value: v.code,
              label: v.name,
              detail: v.fixedPrice && v.price != null ? formatNaira(v.price) : undefined,
            }))}
          />
        );
      case 'select':
        return (
          <Select
            key={f.key}
            label={f.label}
            value={values.subscriptionType}
            onChange={(v) => set('subscriptionType', v)}
            error={fieldError('subscription_type')}
            options={(f.options || []).map((o) => ({ value: o.value, label: o.label }))}
            hint={
              renew && verification?.renewalAmount
                ? `Renewal: ${formatNaira(verification.renewalAmount)}`
                : undefined
            }
          />
        );
      case 'quantity':
        return (
          <Input
            key={f.key}
            label={f.label}
            keyboardType="number-pad"
            value={String(values.quantity || '')}
            onChangeText={(v) =>
              set(
                'quantity',
                Math.max(1, Math.min(f.validation?.max || 10, Number(v.replace(/\D/g, '')) || 1)),
              )
            }
            error={fieldError('quantity')}
          />
        );
      default:
        return null;
    }
  };

  // The beneficiary field comes first, as on the website (meter: provider + type, then number).
  const first = (f) =>
    (f.key === 'variation' && service.verify === 'meter') || (detects && f.key === 'beneficiary')
      ? -1
      : 0;
  const ordered = [...service.fields].sort((a, b) => first(a) - first(b));
  const label =
    needsVerify && values.beneficiary
      ? VERIFY_LABEL[service.verify] || 'Verify'
      : total != null
        ? `Pay ${formatNaira(total)}`
        : 'Continue';

  return (
    <Screen edges={['left', 'right']}>
      <T variant="title" accessibilityRole="header">
        {category.name}
      </T>
      <T variant="muted" style={{ marginTop: SPACE(1), marginBottom: SPACE(5) }}>
        {HEADER[category.slug] || 'Paid instantly from your wallet.'}
      </T>
      {formError && <Callout tone="danger">{formError}</Callout>}
      {/* With detection the number comes first and the network tiles follow it. */}
      {!detects && (
        <Providers services={category.services} value={service.code} onChange={onServiceChange} />
      )}
      {ordered.map(renderField)}

      {verification?.ok && (
        <Card
          style={{ marginBottom: SPACE(4), borderColor: colors.success }}
          accessibilityLiveRegion="polite"
        >
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <BadgeCheck size={20} color={colors.success} />
            <T style={{ marginLeft: SPACE(2), fontWeight: '700' }}>Verified</T>
          </View>
          {verification.customerName && (
            <T style={{ marginTop: SPACE(2) }}>{verification.customerName}</T>
          )}
          {verification.address && <T variant="small">{verification.address}</T>}
          {verification.currentBouquet && (
            <T variant="small">{`Current: ${verification.currentBouquet}`}</T>
          )}
          {verification.arrears > 0 && (
            <T
              variant="small"
              color={colors.warning}
            >{`Arrears: ${formatNaira(verification.arrears)}`}</T>
          )}
        </Card>
      )}

      <View style={{ marginBottom: SPACE(4) }}>
        {promoCode && q?.promo ? (
          <Callout tone="success" title={`Promo ${q.promo.code} applied`}>
            {`${q.promo.description || 'Discount'} — you save ${formatNaira(q.promo.discount)}.`}
          </Callout>
        ) : (
          <View style={{ flexDirection: 'row', gap: SPACE(2), alignItems: 'flex-start' }}>
            <Input
              style={{ flex: 1, marginBottom: 0 }}
              label="Promo code (optional)"
              icon={Tag}
              autoCapitalize="characters"
              value={promoInput}
              onChangeText={(v) => {
                setPromoInput(v.toUpperCase());
                setPromoError(null);
              }}
              error={promoError}
            />
            <Button
              title="Apply"
              variant="secondary"
              style={{ marginTop: 29, paddingHorizontal: SPACE(4) }}
              disabled={!promoInput.trim() || !quotable}
              onPress={() => setPromoCode(promoInput.trim())}
            />
          </View>
        )}
      </View>

      {q && (
        <Card style={{ marginBottom: SPACE(4) }} testID="buy-summary">
          <Line label="Amount" value={formatNaira(q.amount)} />
          {q.fee > 0 && <Line label="Service fee" value={formatNaira(q.fee)} />}
          {q.discount > 0 && (
            <Line label="Discount" value={`−${formatNaira(q.discount)}`} tone={colors.success} />
          )}
          <View style={[styles.rule, { backgroundColor: colors.border }]} />
          <Line label="Total" value={formatNaira(q.total)} strong />
          {balance != null && <Line label="Wallet balance" value={formatNaira(balance)} />}
        </Card>
      )}
      {quote.isError && !promoRefused && <Callout tone="danger">{quote.error.message}</Callout>}
      {insufficient && (
        <Callout tone="warning" title="Not enough in your wallet">
          <T variant="muted">
            {`Add ${formatNaira(total - balance)} or more to continue. `}
            <LinkText onPress={() => navigation.navigate('Wallet')}>Fund wallet</LinkText>
          </T>
        </Callout>
      )}

      <Checkbox checked={save} onChange={setSave} label="Save this number for next time">
        <T>Save this number for next time</T>
      </Checkbox>
      <Button
        title={label}
        testID="buy-continue"
        loading={verify.pending || (quotable && quote.isFetching && !q)}
        disabled={
          !values.beneficiary || (!needsVerify && (!ready || insufficient || total == null))
        }
        onPress={onContinue}
      />

      <PayPinSheet
        open={payOpen}
        onClose={() => setPayOpen(false)}
        title="Confirm payment"
        subtitle={
          total != null
            ? `${formatNaira(total)} · ${service.shortName} · ${values.beneficiary}`
            : undefined
        }
        hasPin={user?.hasPin}
        onSetPin={() => {
          setPayOpen(false);
          navigation.navigate('PinSetup');
        }}
        pay={(p) => submit.run(p)}
        pending={submit.pending}
        error={submit.error}
      />
    </Screen>
  );
}

function Line({ label, value, strong, tone }) {
  return (
    <View style={styles.line}>
      <T variant={strong ? 'body' : 'muted'} style={strong && { fontWeight: '700' }}>
        {label}
      </T>
      <T style={[strong && { fontWeight: '800', fontSize: 18 }]} color={tone}>
        {value}
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  providers: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE(2.5) },
  provider: {
    width: '22.5%',
    minWidth: 72,
    alignItems: 'center',
    paddingVertical: SPACE(3),
    paddingHorizontal: SPACE(1),
    borderRadius: RADIUS.card,
    borderWidth: 1.5,
  },
  line: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: SPACE(1) },
  hintRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE(2) },
  hintDot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    fontWeight: '700',
    paddingHorizontal: SPACE(2),
    paddingVertical: 2,
    borderRadius: 999,
    overflow: 'hidden',
    marginBottom: SPACE(2),
  },
  rule: { height: StyleSheet.hairlineWidth, marginVertical: SPACE(2) },
});

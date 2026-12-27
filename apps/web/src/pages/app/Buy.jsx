import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  BadgeCheck,
  Hash,
  Phone,
  Receipt,
  User,
  Wallet as WalletIcon,
  Package,
  Lock,
  Lightbulb,
  ShieldCheck,
  Zap,
  Headphones,
  ArrowRight,
  Tag,
  CalendarClock,
  X,
  Radar,
} from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import {
  detectNetwork,
  prefixTyped,
  serviceForNetwork,
  serviceNetwork,
} from '@nine/shared/network';
import {
  Card,
  Button,
  Input,
  Select,
  Callout,
  Skeleton,
  Stepper,
  OrderSummary,
  NetworkTileGroup,
  AmountChipGroup,
  Modal,
  EmptyState,
} from '../../components/ui/index.js';
import { api } from '../../lib/api.js';
import { useWallet } from '../../lib/wallet.js';
import {
  useCatalogue,
  useBeneficiaries,
  BRAND_COLORS,
  CATEGORY_ICONS,
  newIdempotencyKey,
} from '../../lib/purchases.js';
import { useAuth } from '../../lib/auth.jsx';
import { useSubmit } from '../../lib/useSubmit.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';
import { cn } from '../../lib/cn.js';
import { RepeatModal } from './Scheduled.jsx';

// Amount presets in kobo, per category. Admin-editable presets come with the content engine.
const PRESETS = {
  airtime: [10_000, 20_000, 50_000, 100_000, 200_000, 500_000, 1_000_000],
  'electricity-bill': [100_000, 200_000, 500_000, 1_000_000, 2_000_000],
};
const TILE_CATEGORIES = new Set(['airtime', 'data', 'tv-subscription']);
// Phone-number services whose network we can guess from the number's prefix.
const DETECT_CATEGORIES = new Set(['airtime', 'data']);
// Page header copy, per category (mockups 05/06).
const HEADER = {
  airtime: 'Top up any phone instantly and stay connected.',
  data: 'Buy a data plan for any network in seconds.',
  'electricity-bill': 'Get your electricity token instantly and enjoy uninterrupted power.',
  'tv-subscription': 'Renew or change your TV bouquet without the queue.',
};
const DELIVERY = {
  airtime: 'Your airtime is delivered instantly after payment.',
  data: 'Your data plan is activated instantly after payment.',
  'electricity-bill': 'Your token shows on the receipt and is sent to you by SMS.',
  'tv-subscription': 'Your subscription is updated right after payment.',
};
const VERIFY_LABEL = { meter: 'Verify meter', smartcard: 'Verify card', profile: 'Verify ID' };

const nairaInput = (kobo) => (kobo ? String(kobo / 100) : '');
const toKobo = (s) => {
  const n = Number(String(s).replace(/[,\s₦]/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
};

function useDebounced(value, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export default function Buy() {
  const { category: slug } = useParams();
  const [params, setParams] = useSearchParams();
  const catalogue = useCatalogue();
  const category = catalogue.data?.categories.find((c) => c.slug === slug);
  useDocumentMeta(`${category?.name || 'Pay bills'} | The Nine Energy`);

  if (catalogue.isPending) return <Skeleton className="h-[32rem]" />;
  if (catalogue.isError)
    return <Callout tone="danger">We couldn’t load this service. Refresh to try again.</Callout>;
  if (!category)
    return (
      <EmptyState
        as="h1"
        title="Service unavailable"
        description="This service isn’t available right now."
        action={
          <Button as={Link} to="/app/services" variant="secondary">
            See all services
          </Button>
        }
      />
    );
  const code = params.get('service');
  const service = category.services.find((s) => s.code === code) || category.services[0];
  return (
    <BuyForm
      // Keyed by category: switching network/provider keeps what the customer typed.
      key={category.slug}
      category={category}
      service={service}
      initial={{
        beneficiary: params.get('beneficiary') || '',
        variation: params.get('variation') || '',
        amount: Number(params.get('amount')) || null,
      }}
      onServiceChange={(next) => setParams({ service: next }, { replace: true })}
    />
  );
}

function BuyForm({ category, service, initial, onServiceChange }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user } = useAuth();
  const wallet = useWallet();
  const fields = useMemo(
    () => Object.fromEntries(service.fields.map((f) => [f.key, f])),
    [service.fields],
  );
  const presets = PRESETS[category.slug] || [];

  const [values, setValues] = useState(() => ({
    beneficiary: initial.beneficiary,
    variation:
      initial.variation ||
      (fields.variation?.required && service.variations.length === 1
        ? service.variations[0].code
        : ''),
    amount: initial.amount,
    phone: '',
    subscriptionType: fields.subscription_type ? 'change' : undefined,
    quantity: fields.quantity ? 1 : undefined,
  }));
  const [otherAmount, setOtherAmount] = useState(
    initial.amount && !presets.includes(initial.amount) ? nairaInput(initial.amount) : '',
  );
  const [useOther, setUseOther] = useState(Boolean(otherAmount));
  const [verification, setVerification] = useState(null);
  // A different network/provider has its own plans and verification; typed details stay.
  const serviceRef = useRef(service.code);
  useEffect(() => {
    if (serviceRef.current === service.code) return;
    serviceRef.current = service.code;
    setVerification(null);
    setValues((v) => ({
      ...v,
      variation:
        fields.variation?.required && service.variations.length === 1
          ? service.variations[0].code
          : service.variations.some((x) => x.code === v.variation)
            ? v.variation
            : '',
    }));
  }, [service.code, service.variations, fields.variation]);
  const [pinOpen, setPinOpen] = useState(false);
  const [repeatOpen, setRepeatOpen] = useState(false);
  const [save, setSave] = useState(false);
  const [promoOpen, setPromoOpen] = useState(false);
  const [promoInput, setPromoInput] = useState('');
  const [promoCode, setPromoCode] = useState('');
  const [promoError, setPromoError] = useState(null);
  const set = (k, v) => {
    setValues((s) => ({ ...s, [k]: v }));
    submit.clearField(k);
    if (k === 'beneficiary' || (k === 'variation' && service.verify === 'meter'))
      setVerification(null);
  };

  const variation = service.variations.find((v) => v.code === values.variation);
  const renew = values.subscriptionType === 'renew';
  const fixed = Boolean(variation?.fixedPrice) && !renew;
  const beneficiaries = useBeneficiaries(service.code);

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
        matches: detected && serviceNetwork(service.code) === detected.network,
        available: detected ? serviceForNetwork(category.services, detected.network) : null,
        pick: onServiceChange,
      }
    : null;

  // Verification (meter / smartcard / profile)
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

  // Live quote
  const quoteInput = useDebounced({
    service: service.code,
    variation: renew ? undefined : values.variation || undefined,
    amount: fixed || renew ? undefined : values.amount || undefined,
    quantity: values.quantity,
    subscriptionType: values.subscriptionType,
    beneficiary: renew ? values.beneficiary : undefined,
    promoCode: promoCode || undefined,
  });
  const quotable =
    (renew ? Boolean(verification?.renewalAmount) : fixed || Boolean(values.amount)) &&
    (!fields.variation?.required || Boolean(values.variation));
  const quote = useQuery({
    queryKey: ['quote', quoteInput],
    queryFn: () => api('/purchases/quote', { method: 'POST', body: quoteInput }),
    enabled: quotable,
    retry: false,
    staleTime: 15_000,
  });
  // A rejected promo code shouldn't block the order: drop it and say why.
  // Only for the code the quote was asked about: the debounced input can lag a new code.
  const promoRejected =
    quoteInput.promoCode === promoCode ? quote.error?.fields?.promoCode : undefined;
  useEffect(() => {
    if (promoRejected && promoCode) {
      setPromoError(promoRejected);
      setPromoCode('');
    }
  }, [promoRejected, promoCode]);
  const q = quotable ? quote.data?.quote : null;
  const balance = wallet.data?.balance ?? 0;
  const total = q?.total ?? null;
  const insufficient = total != null && total > balance;

  const submit = useSubmit(async ({ pin, key }) => {
    const r = await api('/purchases', {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      body: {
        service: service.code,
        variation: renew ? undefined : values.variation || undefined,
        beneficiary: values.beneficiary,
        amount: fixed || renew ? undefined : values.amount || undefined,
        phone: values.phone || undefined,
        quantity: values.quantity,
        subscriptionType: values.subscriptionType,
        saveBeneficiary: save || undefined,
        promoCode: q?.promo?.code || undefined,
        pin,
      },
    });
    qc.invalidateQueries({ queryKey: ['wallet'] });
    qc.invalidateQueries({ queryKey: ['transactions'] });
    qc.invalidateQueries({ queryKey: ['beneficiaries'] });
    navigate(`/app/transactions/${r.transaction.reference}`, {
      state: { fresh: true },
    });
    return r;
  });

  const needsVerify = service.verify !== 'none' && !verification?.ok;
  // Renewals and multi-quantity orders change price over time; keep repeats to simple orders.
  const canRepeat = !renew && !fields.quantity;
  const canContinue =
    values.beneficiary &&
    (!fields.variation?.required || values.variation) &&
    (renew ? verification?.renewalAmount : fixed || values.amount) &&
    !needsVerify &&
    !insufficient;

  const onContinue = (e) => {
    e.preventDefault();
    if (needsVerify && values.beneficiary) {
      verify.run();
      return;
    }
    if (canContinue) setPinOpen(true);
  };

  const formError =
    submit.error && !Object.keys(submit.fields).length && !isPinError(submit.error)
      ? submit.error.message
      : null;

  const step = verification?.ok || (service.verify === 'none' && values.beneficiary) ? 1 : 0;

  return (
    <div className="space-y-6">
      <PageHeader category={category} />

      <Stepper
        steps={
          service.verify === 'meter'
            ? ['Enter details', 'Confirm payment', 'Get token']
            : ['Enter details', 'Confirm payment', 'Done']
        }
        current={step}
        className="mx-auto max-w-2xl"
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.5fr_1fr] [&>*]:min-w-0">
        <Card as="form" onSubmit={onContinue} noValidate aria-label={`${category.name} details`}>
          <div className="space-y-6">
            <CardTitle n={1}>
              {service.verify === 'meter' ? 'Enter meter details' : 'Enter details'}
            </CardTitle>
            {formError && <Callout tone="danger">{formError}</Callout>}
            {/* With detection the number comes first: the network follows from it. */}
            {!detects && (
              <ProviderPicker category={category} service={service} onChange={onServiceChange} />
            )}

            {[...service.fields]
              .sort((a, b) => (detects ? (b.key === 'beneficiary') - (a.key === 'beneficiary') : 0))
              .flatMap((f) => [
                <Field
                  key={f.key}
                  field={f}
                  service={service}
                  values={values}
                  set={set}
                  error={submit.fields[fieldErrorKey(f.key)]}
                  presets={presets}
                  otherAmount={otherAmount}
                  setOtherAmount={setOtherAmount}
                  useOther={useOther}
                  setUseOther={setUseOther}
                  verification={verification}
                  verify={verify}
                  beneficiaries={beneficiaries.data?.items || []}
                  userPhone={user.phone}
                  detection={f.key === 'beneficiary' ? detection : null}
                />,
                detects && f.key === 'beneficiary' && (
                  <ProviderPicker
                    key="providers"
                    category={category}
                    service={service}
                    onChange={onServiceChange}
                    detected={detection.matches ? detected.network : null}
                  />
                ),
              ])}

            {verification?.ok && !verification.skipped && (
              <Callout tone="success" icon={BadgeCheck} title={verification.customerName}>
                {[
                  verification.address,
                  verification.meterType,
                  verification.currentBouquet && `Current: ${verification.currentBouquet}`,
                  verification.dueDate && `Due ${verification.dueDate}`,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Verified'}
              </Callout>
            )}

            <label className="flex items-center gap-3 text-[15px]">
              <input
                type="checkbox"
                checked={save}
                onChange={(e) => setSave(e.target.checked)}
                className="h-5 w-5 accent-[var(--color-primary,#FBBC04)]"
              />
              Save this {fields.beneficiary?.label.toLowerCase() || 'beneficiary'} for next time
            </label>
            {service.verify === 'meter' && !verification?.ok && (
              <Callout tone="warning" icon={Lightbulb}>
                <strong>Tip:</strong>{' '}
                {fields.beneficiary?.help ||
                  'Enter your meter number exactly as it appears on the meter or your last receipt.'}
              </Callout>
            )}
            {!insufficient && (
              <Button
                type="submit"
                className="w-full"
                loading={verify.pending}
                disabled={!values.beneficiary || (!needsVerify && !canContinue)}
                leftIcon={needsVerify ? undefined : Zap}
                rightIcon={ArrowRight}
              >
                {needsVerify ? 'Check & continue' : 'Proceed to pay'}
              </Button>
            )}
          </div>
        </Card>

        <Card className="lg:sticky lg:top-24 lg:self-start" aria-label="Review and confirm">
          <CardTitle n={2} className="mb-5">
            Review &amp; Confirm
          </CardTitle>
          <OrderSummary
            header={
              <div className="flex items-center gap-3">
                <ProviderMark service={service} />
                <div className="min-w-0">
                  <p className="font-heading font-semibold">{service.shortName}</p>
                  <p className="truncate text-sm text-muted">
                    {renew
                      ? `Renew ${verification?.currentBouquet || 'current bouquet'}`
                      : variation?.name || category.name}
                  </p>
                </div>
              </div>
            }
            rows={[
              {
                icon: fields.beneficiary?.type === 'phone' ? Phone : Hash,
                label: fields.beneficiary?.label || 'Beneficiary',
                value: values.beneficiary || '—',
              },
              ...(verification?.customerName
                ? [{ icon: User, label: 'Name', value: verification.customerName }]
                : []),
              ...(values.quantity > 1
                ? [{ icon: Package, label: 'Quantity', value: values.quantity }]
                : []),
              { icon: Receipt, label: 'Amount', value: q ? formatNaira(q.amount) : '—' },
              ...(q?.fee
                ? [{ icon: Receipt, label: 'Service fee', value: formatNaira(q.fee) }]
                : []),
              ...(q && q.discount - (q.promoDiscount || 0) > 0
                ? [
                    {
                      icon: Receipt,
                      label: 'Discount',
                      value: `−${formatNaira(q.discount - (q.promoDiscount || 0))}`,
                    },
                  ]
                : []),
              ...(q?.promoDiscount
                ? [
                    {
                      icon: Tag,
                      label: `Promo (${q.promo.code})`,
                      value: `−${formatNaira(q.promoDiscount)}`,
                    },
                  ]
                : []),
            ]}
            total={{ label: 'Total', value: total != null ? formatNaira(total) : '—' }}
            balance={{
              label: 'Wallet balance',
              value: wallet.data ? formatNaira(balance) : '—',
              insufficient,
            }}
          >
            <PromoField
              open={promoOpen}
              setOpen={setPromoOpen}
              input={promoInput}
              setInput={(v) => {
                setPromoInput(v);
                setPromoError(null);
              }}
              applied={q?.promo?.code || (promoCode && quote.isFetching ? promoCode : '')}
              checking={Boolean(promoCode) && quote.isFetching}
              error={promoError}
              onApply={() => {
                const code = promoInput.trim().toUpperCase();
                if (!code) return;
                setPromoError(null);
                if (!quotable) {
                  setPromoError('Choose what you’re buying first.');
                  return;
                }
                setPromoCode(code);
              }}
              onRemove={() => {
                setPromoCode('');
                setPromoInput('');
              }}
            />
            {quote.error && quotable && !quote.error.fields?.promoCode && (
              <p className="text-sm text-danger" role="alert">
                {quote.error.message}
              </p>
            )}
            {insufficient ? (
              <Button as={Link} to="/app/wallet" leftIcon={WalletIcon} className="w-full">
                Fund wallet
              </Button>
            ) : (
              <Button
                type="button"
                className="w-full"
                loading={verify.pending}
                disabled={!values.beneficiary || (!needsVerify && !canContinue)}
                onClick={onContinue}
              >
                {needsVerify ? VERIFY_LABEL[service.verify] || 'Verify' : 'Pay now'}
              </Button>
            )}
            <p className="flex items-center justify-center gap-2 text-sm text-muted">
              <Lock className="h-4 w-4" aria-hidden /> Paid from your wallet. Confirm with your PIN.
            </p>
            {DELIVERY[category.slug] && (
              <p className="flex items-start gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm">
                <Zap className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
                {DELIVERY[category.slug]}
              </p>
            )}
            {canRepeat && (
              <button
                type="button"
                onClick={() => setRepeatOpen(true)}
                disabled={!values.beneficiary || needsVerify || !(fixed || values.amount)}
                className="flex w-full items-center justify-center gap-2 text-sm font-medium text-primary hover:underline disabled:cursor-not-allowed disabled:text-muted disabled:no-underline"
              >
                <CalendarClock className="h-4 w-4" aria-hidden /> Repeat this automatically
              </button>
            )}
          </OrderSummary>
        </Card>
      </div>

      <TrustStrip />

      {canRepeat && (
        <RepeatModal
          open={repeatOpen}
          onClose={() => setRepeatOpen(false)}
          hasPin={user.hasPin}
          service={service}
          order={{
            service: service.code,
            variation: values.variation || undefined,
            beneficiary: values.beneficiary,
            amount: fixed ? undefined : values.amount || undefined,
            phone: values.phone || undefined,
            quantity: values.quantity,
          }}
          summary={`${variation?.name || service.shortName} · ${values.beneficiary}${
            total != null ? ` · ${formatNaira(total)}` : ''
          }`}
        />
      )}

      <PinModal
        open={pinOpen}
        onClose={() => !submit.pending && setPinOpen(false)}
        total={total}
        service={service}
        beneficiary={values.beneficiary}
        hasPin={user.hasPin}
        submit={submit}
        onDone={() => setPinOpen(false)}
      />
    </div>
  );
}

const isPinError = (e) => ['PIN_INVALID', 'PIN_LOCKED', 'PIN_NOT_SET'].includes(e?.code);
const fieldErrorKey = (k) => (k === 'subscription_type' ? 'subscriptionType' : k);

function ProviderMark({ service, size = 'h-11 w-11' }) {
  const [bg, fg] = BRAND_COLORS[service.code] || ['#FBBC04', '#000'];
  return service.image ? (
    <img src={service.image} alt="" className={cn(size, 'rounded-lg object-contain')} />
  ) : (
    <span
      aria-hidden
      className={cn(
        size,
        'grid shrink-0 place-items-center rounded-lg font-heading text-xs font-extrabold',
      )}
      style={{ backgroundColor: bg, color: fg }}
    >
      {service.shortName.slice(0, 4).toUpperCase()}
    </span>
  );
}

/** What the number says about its network, under the phone field. Read out as it changes. */
function NetworkHint({ typed, detected, unknown, selected, matches, available, pick }) {
  let body = null;
  if (detected && !available)
    body = (
      <span className="text-muted">
        {detected.name} number. {detected.name} isn’t available here right now.
      </span>
    );
  else if (detected && matches) {
    const [color, text] = BRAND_COLORS[selected.code] || ['#262626', '#fff'];
    body = (
      <span className="flex items-center gap-2 text-success" data-testid="network-detected">
        <span
          aria-hidden
          className="grid h-5 w-5 place-items-center rounded-full text-[9px] font-extrabold"
          style={{ background: color, color: text }}
        >
          {detected.name.slice(0, 1)}
        </span>
        <span>
          <strong>{detected.name}</strong> number detected. We’ve selected {selected.shortName} for
          you.
        </span>
      </span>
    );
  } else if (detected)
    body = (
      <span className="text-muted">
        This looks like a {detected.name} number. Ported to {selected.shortName}? Keep it, or{' '}
        <button
          type="button"
          className="font-semibold text-primary underline-offset-2 hover:underline"
          onClick={() => pick(available.code)}
        >
          use {detected.name}
        </button>
        .
      </span>
    );
  else if (unknown)
    body = (
      <span className="text-muted">
        We couldn’t tell the network from this number. Choose it below.
      </span>
    );
  else if (typed > 0)
    body = (
      <span className="flex items-center gap-2 text-muted" data-testid="network-detecting">
        <Radar className="h-4 w-4 animate-pulse text-primary" aria-hidden />
        Detecting network…
      </span>
    );
  return (
    <p role="status" aria-live="polite" className="min-h-5 text-sm">
      {body}
    </p>
  );
}

function ProviderPicker({ category, service, onChange, detected }) {
  if (category.services.length === 1) return null;
  const label = category.slug === 'tv-subscription' ? 'Provider' : 'Network';
  if (TILE_CATEGORIES.has(category.slug) && category.services.length <= 8) {
    return (
      <div className="space-y-2">
        <p className="flex items-center gap-2 text-[15px] font-medium">
          {label}
          {detected && (
            <span className="rounded-full bg-success/10 px-2 py-0.5 text-xs font-semibold text-success">
              Auto-selected
            </span>
          )}
        </p>
        <NetworkTileGroup
          label={label}
          networks={category.services.map((s) => {
            const [color, textColor] = BRAND_COLORS[s.code] || [];
            return { name: s.shortName, logo: s.image, color, textColor };
          })}
          value={service.shortName}
          onChange={(name) => onChange(category.services.find((s) => s.shortName === name).code)}
        />
      </div>
    );
  }
  return (
    <Select
      label={category.slug === 'electricity-bill' ? 'Electricity company' : 'Provider'}
      value={service.code}
      onChange={(e) => onChange(e.target.value)}
      options={category.services.map((s) => ({ value: s.code, label: s.shortName }))}
    />
  );
}

function Field({
  field: f,
  service,
  values,
  set,
  error,
  presets,
  otherAmount,
  setOtherAmount,
  useOther,
  setUseOther,
  verification,
  verify,
  beneficiaries,
  userPhone,
  detection,
}) {
  const renew = values.subscriptionType === 'renew';
  switch (f.type) {
    case 'phone':
    case 'meter':
    case 'smartcard':
    case 'text': {
      if (f.key === 'phone') {
        return (
          <Input
            label={f.label}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder={userPhone ? `Defaults to ${localPhone(userPhone)}` : f.placeholder}
            hint={f.help}
            value={values.phone}
            onChange={(e) => set('phone', e.target.value)}
            error={error}
          />
        );
      }
      const canVerify = service.verify !== 'none';
      return (
        <div className="space-y-2">
          <Input
            label={f.label}
            required
            type={f.type === 'phone' ? 'tel' : 'text'}
            inputMode={f.type === 'text' ? 'text' : 'numeric'}
            autoComplete={f.type === 'phone' ? 'tel' : 'off'}
            placeholder={f.placeholder || undefined}
            hint={f.help}
            value={values.beneficiary}
            onChange={(e) => set('beneficiary', e.target.value)}
            onBlur={() => {
              const pattern = f.validation?.pattern;
              if (
                canVerify &&
                !verification &&
                values.beneficiary &&
                (!pattern || new RegExp(pattern).test(values.beneficiary.replace(/\s+/g, ''))) &&
                (service.verify !== 'meter' || values.variation)
              )
                verify.run();
            }}
            error={error || verify.fields.beneficiary || (verify.error && verify.error.message)}
            rightSlot={
              canVerify && verification?.ok ? (
                <BadgeCheck className="mr-3 h-5 w-5 text-success" aria-label="Verified" />
              ) : null
            }
          />
          {detection && <NetworkHint {...detection} />}
          {beneficiaries.length > 0 && (
            <div className="flex flex-wrap gap-2" aria-label="Saved">
              {beneficiaries.slice(0, 4).map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => {
                    set('beneficiary', b.beneficiary);
                    if (b.variation) set('variation', b.variation);
                  }}
                  className="rounded-full border border-line px-3 py-1 text-sm hover:border-primary"
                >
                  {b.nickname ? `${b.nickname} · ` : ''}
                  {b.beneficiary}
                </button>
              ))}
            </div>
          )}
        </div>
      );
    }
    case 'amount':
      return (
        <div className="space-y-3">
          {presets.length > 0 && (
            <>
              <p className="text-[15px] font-medium">Select amount</p>
              <AmountChipGroup
                amounts={presets}
                value={values.amount}
                otherSelected={useOther}
                onChange={(a) => {
                  setUseOther(false);
                  set('amount', a);
                }}
                onOther={() => {
                  setUseOther(true);
                  set('amount', toKobo(otherAmount));
                }}
              />
            </>
          )}
          {(useOther || presets.length === 0) && (
            <Input
              label={presets.length ? 'Enter amount (₦)' : `${f.label} (₦)`}
              inputMode="decimal"
              value={otherAmount}
              placeholder={`Min ₦${(service.minAmount / 100).toLocaleString('en-NG')}`}
              onChange={(e) => {
                setOtherAmount(e.target.value);
                set('amount', toKobo(e.target.value));
              }}
              error={error}
              hint={
                verification?.minimumAmount
                  ? `Minimum for this meter: ${formatNaira(verification.minimumAmount)}`
                  : undefined
              }
            />
          )}
          {error && !useOther && presets.length > 0 && (
            <p className="text-sm text-danger" role="alert">
              {error}
            </p>
          )}
        </div>
      );
    case 'variation':
      if (renew) return null;
      return (
        <Select
          label={f.label}
          required={f.required}
          placeholder={`Choose ${f.label.toLowerCase()}`}
          value={values.variation}
          onChange={(e) => set('variation', e.target.value)}
          error={error}
          options={service.variations.map((v) => ({
            value: v.code,
            label: v.fixedPrice && v.price != null ? `${v.name} — ${formatNaira(v.price)}` : v.name,
          }))}
        />
      );
    case 'select':
      return (
        <Select
          label={f.label}
          value={values.subscriptionType}
          onChange={(e) => set('subscriptionType', e.target.value)}
          error={error}
          options={f.options || []}
          hint={
            values.subscriptionType === 'renew' && verification?.renewalAmount
              ? `Renewal: ${formatNaira(verification.renewalAmount)}`
              : undefined
          }
        />
      );
    case 'quantity':
      return (
        <Input
          label={f.label}
          type="number"
          inputMode="numeric"
          min={f.validation?.min || 1}
          max={f.validation?.max || 10}
          value={values.quantity}
          onChange={(e) =>
            set(
              'quantity',
              Math.max(1, Math.min(f.validation?.max || 10, Number(e.target.value) || 1)),
            )
          }
          error={error}
        />
      );
    default:
      return null;
  }
}

const localPhone = (e164) => (e164?.startsWith('+234') ? `0${e164.slice(4)}` : e164);

function PinModal({ open, onClose, total, service, beneficiary, hasPin, submit, onDone }) {
  const [pin, setPin] = useState('');
  const keyRef = useRef(null);
  useEffect(() => {
    if (open) {
      keyRef.current = newIdempotencyKey();
      setPin('');
    }
  }, [open]);
  const pinError = isPinError(submit.error) ? submit.error.message : null;
  const otherError =
    submit.error && !pinError ? Object.values(submit.fields)[0] || submit.error.message : null;
  const confirm = async (e) => {
    e.preventDefault();
    if (pin.length !== 4) return;
    const r = await submit.run({ pin, key: keyRef.current });
    if (r) onDone();
    else setPin('');
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title="Enter your PIN"
      description={
        total != null
          ? `Pay ${formatNaira(total)} for ${service.shortName} · ${beneficiary}`
          : undefined
      }
      dismissible={!submit.pending}
    >
      {!hasPin ? (
        <div className="space-y-4">
          <Callout tone="warning">Set a 4-digit transaction PIN before you pay.</Callout>
          <Button as={Link} to="/app/settings/security#pin" className="w-full">
            Set PIN
          </Button>
        </div>
      ) : (
        <form onSubmit={confirm} className="space-y-5">
          {otherError && <Callout tone="danger">{otherError}</Callout>}
          <Input
            label="Transaction PIN"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            maxLength={4}
            pattern="\d{4}"
            autoFocus
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
            placeholder="••••"
            error={pinError}
            inputClassName="text-center font-heading text-2xl tracking-[0.6em] placeholder:tracking-[0.6em]"
          />
          <Button
            type="submit"
            className="w-full"
            loading={submit.pending}
            disabled={pin.length !== 4}
          >
            Confirm payment
          </Button>
          <Link
            to="/app/settings/security#pin"
            className="block text-center text-sm text-primary hover:underline"
          >
            Forgot PIN?
          </Link>
        </form>
      )}
    </Modal>
  );
}

function PromoField({
  open,
  setOpen,
  input,
  setInput,
  applied,
  checking,
  error,
  onApply,
  onRemove,
}) {
  if (applied && !checking)
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl border border-success/40 bg-success/10 px-4 py-3 text-sm">
        <span className="flex items-center gap-2">
          <Tag className="h-4 w-4 text-success" aria-hidden />
          Code <strong className="font-heading">{applied}</strong> applied
        </span>
        <button
          type="button"
          onClick={onRemove}
          className="rounded-full p-1 text-muted hover:bg-white/10 hover:text-white"
          aria-label="Remove promo code"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
    );
  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-sm font-medium text-primary hover:underline"
      >
        Have a promo code?
      </button>
    );
  return (
    <div className="flex items-start gap-2">
      <Input
        label="Promo code"
        className="flex-1"
        value={input}
        autoCapitalize="characters"
        autoComplete="off"
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            onApply();
          }
        }}
        error={error}
      />
      <Button
        type="button"
        variant="secondary"
        className="mt-7"
        loading={checking}
        onClick={onApply}
        disabled={!input.trim()}
      >
        Apply
      </Button>
    </div>
  );
}

function PageHeader({ category }) {
  const Icon = CATEGORY_ICONS[category.icon] || CATEGORY_ICONS.grid;
  const banner = category.slug === 'electricity-bill' ? '/img/banner-electricity' : null;
  return (
    <div className="relative overflow-hidden rounded-card border border-line bg-surface-1">
      {banner ? (
        <picture aria-hidden>
          <source srcSet={`${banner}.webp`} type="image/webp" />
          <img
            src={`${banner}.jpg`}
            alt=""
            className="absolute inset-y-0 right-0 hidden h-full w-1/2 object-cover opacity-90 [mask-image:linear-gradient(to_right,transparent,black_40%)] md:block"
          />
        </picture>
      ) : (
        <div
          aria-hidden
          className="pointer-events-none absolute -right-16 -top-24 h-64 w-[28rem] rotate-[-12deg] rounded-full bg-gradient-to-r from-transparent via-primary/25 to-flame/30 blur-2xl"
        />
      )}
      <div className="relative flex items-center gap-4 px-5 py-6 md:px-8 md:py-8">
        <Link
          to="/app/services"
          className="rounded-full p-2 text-muted hover:bg-white/10 hover:text-white"
          aria-label="Back to services"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden />
        </Link>
        <Icon className="hidden h-12 w-12 shrink-0 text-primary sm:block" aria-hidden />
        <div className="min-w-0">
          <h1 className="font-heading text-3xl font-bold md:text-[40px] md:leading-tight">
            Buy {category.name}
          </h1>
          {HEADER[category.slug] && (
            <p className="mt-1 text-[15px] text-white/85 md:text-[17px]">{HEADER[category.slug]}</p>
          )}
        </div>
      </div>
    </div>
  );
}

function CardTitle({ n, children, className }) {
  return (
    <h2 className={cn('flex items-center gap-3 font-heading text-xl font-semibold', className)}>
      <span
        aria-hidden
        className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary text-base font-bold text-black"
      >
        {n}
      </span>
      {children}
    </h2>
  );
}

function TrustStrip() {
  return (
    <ul
      aria-label="Why pay with us"
      className="grid gap-4 rounded-card border border-line bg-surface-1 px-5 py-5 sm:grid-cols-3 sm:divide-x sm:divide-line md:px-8"
    >
      {[
        [ShieldCheck, 'Secure & reliable', 'Protected by your PIN'],
        [Zap, 'Instant delivery', 'Most orders complete in seconds'],
        [Headphones, 'Help when you need it', 'Raise a ticket from any receipt'],
      ].map(([Icon, title, text]) => (
        <li key={title} className="flex items-center gap-4 sm:px-5 first:sm:pl-0">
          <Icon className="h-9 w-9 shrink-0 text-primary" aria-hidden />
          <div>
            <p className="font-heading font-semibold">{title}</p>
            <p className="text-sm text-muted">{text}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

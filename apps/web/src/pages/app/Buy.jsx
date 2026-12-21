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
} from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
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
  newIdempotencyKey,
} from '../../lib/purchases.js';
import { useAuth } from '../../lib/auth.jsx';
import { useSubmit } from '../../lib/useSubmit.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';
import { cn } from '../../lib/cn.js';

// Amount presets in kobo, per category. Admin-editable presets come with the content engine.
const PRESETS = {
  airtime: [10_000, 20_000, 50_000, 100_000, 200_000],
  'electricity-bill': [100_000, 200_000, 500_000, 1_000_000, 2_000_000],
};
const TILE_CATEGORIES = new Set(['airtime', 'data', 'tv-subscription']);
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
  const [save, setSave] = useState(false);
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
      <div className="flex items-center gap-3">
        <Link
          to="/app/services"
          className="rounded-full p-2 text-muted hover:bg-white/10 hover:text-white"
          aria-label="Back to services"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden />
        </Link>
        <h1 className="font-heading text-3xl font-bold">Buy {category.name}</h1>
      </div>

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
            {formError && <Callout tone="danger">{formError}</Callout>}
            <ProviderPicker category={category} service={service} onChange={onServiceChange} />

            {service.fields.map((f) => (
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
              />
            ))}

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
          </div>
        </Card>

        <Card className="lg:sticky lg:top-24 lg:self-start" aria-label="Review and confirm">
          <h2 className="mb-5 font-heading text-xl font-semibold">Review &amp; Confirm</h2>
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
              ...(q?.discount
                ? [{ icon: Receipt, label: 'Discount', value: `−${formatNaira(q.discount)}` }]
                : []),
            ]}
            total={{ label: 'Total', value: total != null ? formatNaira(total) : '—' }}
            balance={{
              label: 'Wallet balance',
              value: wallet.data ? formatNaira(balance) : '—',
              insufficient,
            }}
          >
            {quote.error && quotable && (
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
          </OrderSummary>
        </Card>
      </div>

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

function ProviderPicker({ category, service, onChange }) {
  if (category.services.length === 1) return null;
  const label = category.slug === 'tv-subscription' ? 'Provider' : 'Network';
  if (TILE_CATEGORIES.has(category.slug) && category.services.length <= 8) {
    return (
      <div className="space-y-2">
        <p className="text-[15px] font-medium">{label}</p>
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

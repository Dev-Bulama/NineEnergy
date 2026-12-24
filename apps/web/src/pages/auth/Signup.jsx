import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Mail, Phone, User, Gift } from 'lucide-react';
import { signupSchema } from '@nine/shared/schemas/auth';
import { Button, Input, Callout } from '../../components/ui/index.js';
import { PasswordInput, Checkbox, Turnstile } from '../../components/auth/fields.jsx';
import { AuthHeading } from '../../components/auth/AuthLayout.jsx';
import { api } from '../../lib/api.js';
import { useAuth, safeNext } from '../../lib/auth.jsx';
import { useSubmit } from '../../lib/useSubmit.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';
import { useAuthConfig, MfaStep } from './Login.jsx';
import GoogleSignIn from '../../components/auth/GoogleSignIn.jsx';

function strength(pw) {
  let s = 0;
  if (pw.length >= 8) s++;
  if (pw.length >= 12) s++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) s++;
  if (/\d/.test(pw)) s++;
  if (/[^A-Za-z0-9]/.test(pw)) s++;
  return Math.min(4, s);
}
const LEVELS = ['Too weak', 'Weak', 'Fair', 'Good', 'Strong'];
const BAR = ['bg-danger', 'bg-danger', 'bg-warning', 'bg-primary', 'bg-success'];

export default function Signup() {
  useDocumentMeta('Create your account | The Nine Energy');
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { setUser } = useAuth();
  const config = useAuthConfig();
  const [captchaToken, setCaptchaToken] = useState('');
  const [mfa, setMfa] = useState(null);
  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    password: '',
    referralCode: (params.get('ref') || '').toUpperCase().slice(0, 16),
    acceptTerms: false,
  });

  const submit = useSubmit(async (e) => {
    e.preventDefault();
    const parsed = signupSchema.safeParse(form);
    if (!parsed.success) {
      const fields = {};
      for (const i of parsed.error.issues) fields[i.path[0]] ??= i.message;
      const err = new Error('Please check the highlighted fields.');
      err.fields = fields;
      throw err;
    }
    try {
      const res = await api('/auth/signup', {
        method: 'POST',
        body: { ...form, ...(captchaToken ? { captchaToken } : {}) },
      });
      signedIn(res.user);
    } catch (err) {
      // Already a customer on the old app: "Welcome back" instead of "email taken".
      if (err.code === 'CLAIM_REQUIRED')
        return navigate(`/welcome-back${window.location.search}`, {
          state: { identifier: form.email },
        });
      throw err;
    }
  });

  function signedIn(user) {
    setUser(user);
    const next = safeNext(params.get('next'));
    // Verification is on only if the site requires it (Admin › Settings › Security).
    navigate(user.needsVerification ? `/verify?next=${encodeURIComponent(next)}` : next, {
      replace: true,
    });
  }

  const set = (k) => (e) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    submit.clearField(k);
  };
  const f = submit.fields;
  const pw = strength(form.password);

  if (mfa) return <MfaStep mfa={mfa} onBack={() => setMfa(null)} onDone={signedIn} />;

  return (
    <>
      <AuthHeading
        title="Create your account"
        subtitle={
          config.data?.requireEmailVerification && config.data?.requirePhoneVerification
            ? 'It takes a minute. You’ll verify your email and phone next.'
            : config.data?.requireEmailVerification
              ? 'It takes a minute. You’ll verify your email next.'
              : config.data?.requirePhoneVerification
                ? 'It takes a minute. You’ll verify your phone next.'
                : 'It takes a minute.'
        }
      />
      {submit.error && !Object.keys(f).filter((k) => f[k]).length && (
        <Callout tone="danger" className="mb-6">
          {submit.error.message}
        </Callout>
      )}
      <form onSubmit={submit.run} noValidate className="space-y-5">
        <div className="grid gap-5 sm:grid-cols-2">
          <Input
            label="First name"
            leftIcon={User}
            autoComplete="given-name"
            value={form.firstName}
            onChange={set('firstName')}
            error={f.firstName}
            required
            autoFocus
          />
          <Input
            label="Last name"
            autoComplete="family-name"
            value={form.lastName}
            onChange={set('lastName')}
            error={f.lastName}
            required
          />
        </div>
        <Input
          label="Email address"
          type="email"
          leftIcon={Mail}
          autoComplete="email"
          value={form.email}
          onChange={set('email')}
          error={f.email}
          required
        />
        <Input
          label="Phone number"
          type="tel"
          leftIcon={Phone}
          autoComplete="tel-national"
          inputMode="tel"
          placeholder="0801 234 5678"
          value={form.phone}
          onChange={set('phone')}
          error={f.phone}
          hint={
            config.data?.requirePhoneVerification
              ? 'Nigerian mobile number. We’ll send a code to verify it.'
              : 'Nigerian mobile number.'
          }
          required
        />
        <div>
          <PasswordInput
            autoComplete="new-password"
            value={form.password}
            onChange={set('password')}
            error={f.password}
            hint="At least 8 characters, with a letter and a number."
            required
          />
          {form.password && (
            <div className="mt-2 flex items-center gap-3" aria-live="polite">
              <div className="flex flex-1 gap-1">
                {[0, 1, 2, 3].map((i) => (
                  <span
                    key={i}
                    className={`h-1.5 flex-1 rounded-full ${i < pw ? BAR[pw] : 'bg-surface-3'}`}
                  />
                ))}
              </div>
              <span className="w-16 text-right text-sm text-muted">{LEVELS[pw]}</span>
            </div>
          )}
        </div>
        <Input
          label="Referral code (optional)"
          leftIcon={Gift}
          value={form.referralCode}
          onChange={(e) => set('referralCode')({ target: { value: e.target.value.toUpperCase() } })}
          error={f.referralCode}
          autoComplete="off"
        />
        <Checkbox
          checked={form.acceptTerms}
          onChange={(v) => {
            setForm((s) => ({ ...s, acceptTerms: v }));
            submit.clearField('acceptTerms');
          }}
          error={f.acceptTerms}
        >
          I agree to the{' '}
          <Link
            to="/terms"
            target="_blank"
            className="font-medium text-primary underline-offset-2 hover:underline"
          >
            Terms of Service
          </Link>{' '}
          and{' '}
          <Link
            to="/privacy"
            target="_blank"
            className="font-medium text-primary underline-offset-2 hover:underline"
          >
            Privacy Policy
          </Link>
          .
        </Checkbox>
        <Turnstile siteKey={config.data?.captchaSiteKey} onToken={setCaptchaToken} />
        <Button type="submit" size="lg" fullWidth loading={submit.pending}>
          Create account
        </Button>
      </form>
      {config.data?.google && (
        <div className="mt-5">
          <GoogleSignIn
            clientId={config.data.google.clientId}
            referralCode={form.referralCode}
            onSignedIn={signedIn}
            onMfa={setMfa}
          />
        </div>
      )}
      <p className="mt-8 text-center text-[15px] text-muted">
        Already have an account?{' '}
        <Link to="/login" className="font-semibold text-primary hover:underline">
          Sign in
        </Link>
      </p>
    </>
  );
}

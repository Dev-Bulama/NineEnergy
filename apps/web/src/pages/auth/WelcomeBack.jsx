import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Mail, ShieldCheck } from 'lucide-react';
import { CLAIM_MESSAGE } from '@nine/shared/schemas/auth';
import { Button, Input, Callout } from '../../components/ui/index.js';
import { PasswordInput, CodeInput, Checkbox, useCountdown } from '../../components/auth/fields.jsx';
import { AuthHeading } from '../../components/auth/AuthLayout.jsx';
import { api } from '../../lib/api.js';
import { useAuth, safeNext } from '../../lib/auth.jsx';
import { useSubmit } from '../../lib/useSubmit.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';

/**
 * "Welcome back" for customers from the old app: a code to their email proves it's them,
 * then they choose a new password (and give a phone number if we don't have a valid one).
 * Sign in and sign up send them here with the email or phone they typed.
 */
export default function WelcomeBack() {
  useDocumentMeta('Welcome back | The Nine Energy');
  const { state } = useLocation();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { setUser } = useAuth();
  const [identifier, setIdentifier] = useState(state?.identifier || params.get('email') || '');
  const [sent, setSent] = useState(null);
  const [left, setLeft] = useCountdown(0);
  const [form, setForm] = useState({
    code: '',
    password: '',
    confirm: '',
    phone: '',
    acceptTerms: false,
  });

  const start = useSubmit(async (e) => {
    e?.preventDefault();
    const r = await api('/auth/claim/start', { method: 'POST', body: { identifier } });
    setSent(r);
    setLeft(r.resendIn || 60);
  });
  // Already have a code (e.g. an email that arrived late): skip straight to entering it.
  const haveCode = useSubmit(async () => {
    const r = await api('/auth/claim/start', {
      method: 'POST',
      body: { identifier, haveCode: true },
    });
    setSent(r);
  });
  const fromEmail = params.get('code') === 'sent' && params.get('email');
  useEffect(() => {
    if (fromEmail) haveCode.run();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival from the email
  }, []);

  const confirm = useSubmit(async (e) => {
    e.preventDefault();
    if (form.password !== form.confirm) {
      const err = new Error('Passwords don’t match.');
      err.fields = { confirm: 'Passwords don’t match' };
      throw err;
    }
    const res = await api('/auth/claim/confirm', {
      method: 'POST',
      body: {
        identifier,
        code: form.code,
        password: form.password,
        acceptTerms: form.acceptTerms,
        ...(sent.needsPhone ? { phone: form.phone } : {}),
      },
    });
    setUser(res.user);
    const next = safeNext(params.get('next'));
    // Same as signing up: verification only if the site requires it (Admin › Settings › Security).
    navigate(res.user.needsVerification ? `/verify?next=${encodeURIComponent(next)}` : next, {
      replace: true,
    });
  });

  const set = (k) => (v) => {
    setForm((f) => ({ ...f, [k]: v?.target ? v.target.value : v }));
    confirm.clearField(k);
  };

  if (!sent) {
    return (
      <>
        <AuthHeading title="Welcome back" subtitle={CLAIM_MESSAGE} />
        {(start.error || haveCode.error) && (
          <Callout tone="danger" className="mb-6">
            {(start.error || haveCode.error).message}
          </Callout>
        )}
        <form onSubmit={start.run} noValidate className="space-y-5">
          <Input
            label="Email or phone number"
            autoComplete="username"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            required
            autoFocus={!identifier}
          />
          <Button type="submit" size="lg" fullWidth loading={start.pending} leftIcon={Mail}>
            Email me a code
          </Button>
          <Button
            type="button"
            variant="ghost"
            fullWidth
            loading={haveCode.pending}
            disabled={identifier.trim().length < 3}
            onClick={haveCode.run}
          >
            I already have a code
          </Button>
        </form>
        <p className="mt-6 text-center text-muted">
          Already set a new password?{' '}
          <Link to="/login" className="font-semibold text-primary">
            Sign in
          </Link>
        </p>
      </>
    );
  }

  const f = confirm.fields;
  const fieldError = f.code || f.password || f.confirm || f.phone || f.acceptTerms;
  return (
    <>
      <AuthHeading
        title="Confirm it’s you"
        subtitle={`We sent a 6-digit code to ${sent.email}${sent.phone ? ` and ${sent.phone}` : ''}. Enter it below and choose a new password.`}
      />
      {(confirm.error || start.error) && !fieldError && (
        <Callout tone="danger" className="mb-6">
          {(confirm.error || start.error).message}
        </Callout>
      )}
      <form onSubmit={confirm.run} noValidate className="space-y-5">
        <CodeInput label="Code" value={form.code} onChange={set('code')} error={f.code} />
        {sent.needsPhone && (
          <Input
            label="Phone number"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="0801 234 5678"
            hint="We don’t have a valid phone number for you yet. It’s used for receipts and security codes."
            value={form.phone}
            onChange={set('phone')}
            error={f.phone}
            required
          />
        )}
        <PasswordInput
          label="New password"
          autoComplete="new-password"
          value={form.password}
          onChange={set('password')}
          error={f.password}
          hint="At least 8 characters, with a letter and a number."
          required
        />
        <PasswordInput
          label="Confirm password"
          autoComplete="new-password"
          value={form.confirm}
          onChange={set('confirm')}
          error={f.confirm}
          required
        />
        <Checkbox checked={form.acceptTerms} onChange={set('acceptTerms')} error={f.acceptTerms}>
          I agree to the{' '}
          <Link to="/terms" target="_blank" className="font-medium text-primary underline">
            Terms of Service
          </Link>{' '}
          and{' '}
          <Link to="/privacy" target="_blank" className="font-medium text-primary underline">
            Privacy Policy
          </Link>
        </Checkbox>
        <Button type="submit" size="lg" fullWidth loading={confirm.pending} leftIcon={ShieldCheck}>
          Confirm and continue
        </Button>
        <div className="text-center">
          <button
            type="button"
            className="text-sm font-medium text-primary disabled:text-muted"
            disabled={left > 0 || start.pending}
            onClick={() => start.run()}
          >
            {left > 0 ? `Resend code in ${left}s` : 'Resend code'}
          </button>
        </div>
      </form>
    </>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Mail, ShieldCheck, KeyRound } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { Button, Input, Callout } from '../../components/ui/index.js';
import {
  PasswordInput,
  CodeInput,
  Checkbox,
  Turnstile,
  useCountdown,
} from '../../components/auth/fields.jsx';
import { AuthHeading } from '../../components/auth/AuthLayout.jsx';
import GoogleSignIn from '../../components/auth/GoogleSignIn.jsx';
import PasskeySignIn from '../../components/auth/PasskeySignIn.jsx';
import { api } from '../../lib/api.js';
import { useAuth, safeNext } from '../../lib/auth.jsx';
import { useSubmit } from '../../lib/useSubmit.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';

export function useAuthConfig() {
  return useQuery({
    queryKey: ['auth-config'],
    queryFn: () => api('/auth/config'),
    staleTime: 5 * 60_000,
  });
}

/**
 * Sign in (customers and staff). `variant="admin"` changes copy and where staff land.
 * Two steps: password, then (if enabled) the second factor.
 */
export default function Login({ variant = 'user' }) {
  const admin = variant === 'admin';
  useDocumentMeta(admin ? 'Admin sign in | The Nine Energy' : 'Sign in | The Nine Energy');
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { setUser, logout } = useAuth();
  const config = useAuthConfig();
  const [form, setForm] = useState({ identifier: '', password: '', remember: true });
  const [captchaToken, setCaptchaToken] = useState('');
  const [needCaptcha, setNeedCaptcha] = useState(false);
  const [mfa, setMfa] = useState(null);
  const [staffError, setStaffError] = useState(false);

  const finish = useCallback(
    async (user) => {
      if (admin && !user.isStaff) {
        await logout();
        setStaffError(true);
        setMfa(null);
        return;
      }
      setUser(user);
      if (admin) navigate(safeNext(params.get('next'), '/admin'), { replace: true });
      else if (user.needsVerification)
        navigate(`/verify?next=${encodeURIComponent(safeNext(params.get('next')))}`, {
          replace: true,
        });
      else navigate(safeNext(params.get('next')), { replace: true });
    },
    [admin, logout, navigate, params, setUser],
  );

  const submit = useSubmit(async (e) => {
    e.preventDefault();
    setStaffError(false);
    try {
      const res = await api('/auth/login', {
        method: 'POST',
        body: { ...form, ...(captchaToken ? { captchaToken } : {}) },
      });
      if (res.mfaRequired) setMfa(res);
      else await finish(res.user);
    } catch (err) {
      if (err.code === 'CAPTCHA_REQUIRED') setNeedCaptcha(true);
      // A customer from the old app: confirm the account by email code first.
      if (err.code === 'CLAIM_REQUIRED' && !admin)
        return navigate(`/welcome-back${window.location.search}`, {
          state: { identifier: form.identifier },
        });
      throw err;
    }
  });

  if (mfa) return <MfaStep mfa={mfa} onBack={() => setMfa(null)} onDone={finish} />;

  const set = (k) => (e) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    submit.clearField(k);
  };
  const err = submit.error;

  return (
    <>
      <AuthHeading
        title={admin ? 'Admin sign in' : 'Welcome back'}
        subtitle={
          admin
            ? 'Staff access to The Nine Energy console.'
            : 'Sign in to top up, pay bills and track orders.'
        }
      />
      {staffError && (
        <Callout tone="danger" className="mb-6">
          This account doesn’t have admin access.{' '}
          <Link to="/login" className="font-semibold text-primary underline">
            Use the customer sign in
          </Link>
          .
        </Callout>
      )}
      {err && !Object.keys(submit.fields).length && (
        <Callout tone={err.code === 'ACCOUNT_LOCKED' ? 'warning' : 'danger'} className="mb-6">
          {err.message}
          {err.code === 'ACCOUNT_LOCKED' && (
            <>
              {' '}
              <Link to="/forgot-password" className="font-semibold text-primary underline">
                Reset password
              </Link>
            </>
          )}
        </Callout>
      )}
      <form onSubmit={submit.run} noValidate className="space-y-5">
        <Input
          label="Email or phone number"
          leftIcon={Mail}
          autoComplete="username"
          value={form.identifier}
          onChange={set('identifier')}
          error={submit.fields.identifier}
          required
          autoFocus
        />
        <PasswordInput
          autoComplete="current-password"
          value={form.password}
          onChange={set('password')}
          error={submit.fields.password}
          required
        />
        <div className="flex items-center justify-between gap-4">
          <Checkbox
            label="Keep me signed in"
            checked={form.remember}
            onChange={(v) => setForm((f) => ({ ...f, remember: v }))}
          />
          <Link
            to="/forgot-password"
            className="shrink-0 text-[15px] font-medium text-primary hover:underline"
          >
            Forgot password?
          </Link>
        </div>
        {needCaptcha && (
          <Turnstile siteKey={config.data?.captchaSiteKey} onToken={setCaptchaToken} />
        )}
        <Button type="submit" size="lg" fullWidth loading={submit.pending}>
          Sign in
        </Button>
      </form>
      {/* Customers only: staff can't add passkeys and still enter their authenticator code. */}
      {!admin && (
        <div className="mt-5">
          <PasskeySignIn remember={form.remember} onSignedIn={finish} onMfa={setMfa} />
        </div>
      )}
      {!admin && config.data?.google && (
        <div className="mt-5">
          <GoogleSignIn
            clientId={config.data.google.clientId}
            remember={form.remember}
            onSignedIn={finish}
            onMfa={setMfa}
          />
        </div>
      )}
      {!admin && (
        <p className="mt-8 text-center text-[15px] text-muted">
          New to The Nine Energy?{' '}
          <Link
            to={`/signup${params.get('next') ? `?next=${encodeURIComponent(params.get('next'))}` : ''}`}
            className="font-semibold text-primary hover:underline"
          >
            Create an account
          </Link>
        </p>
      )}
    </>
  );
}

export function MfaStep({ mfa, onBack, onDone }) {
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false);
  const [rememberDevice, setRememberDevice] = useState(false);
  const [left, setLeft] = useCountdown(mfa.resendIn || 0);
  const [sentTo, setSentTo] = useState(mfa.destination);
  const inputRef = useRef(null);
  useEffect(() => inputRef.current?.focus(), [recovery]);

  const submit = useSubmit(async (e) => {
    e.preventDefault();
    const res = await api('/auth/2fa/verify', {
      method: 'POST',
      body: { mfaToken: mfa.mfaToken, code: code.trim(), rememberDevice },
    });
    await onDone(res.user);
  });
  const resend = useSubmit(async () => {
    const r = await api('/auth/2fa/resend', { method: 'POST', body: { mfaToken: mfa.mfaToken } });
    setSentTo(r.destination);
    setLeft(r.resendIn);
  });

  return (
    <>
      <AuthHeading
        title="Two-step verification"
        subtitle={
          recovery
            ? 'Enter one of the recovery codes you saved when you turned on two-step verification.'
            : mfa.method === 'sms'
              ? `Enter the 6-digit code we sent to ${sentTo}.`
              : 'Enter the 6-digit code from your authenticator app.'
        }
      />
      {(submit.error || resend.error) && (
        <Callout tone="danger" className="mb-6">
          {(submit.error || resend.error).message}
        </Callout>
      )}
      <form onSubmit={submit.run} noValidate className="space-y-5">
        {recovery ? (
          <Input
            ref={inputRef}
            label="Recovery code"
            leftIcon={KeyRound}
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 11))}
            placeholder="XXXXX-XXXXX"
            autoComplete="off"
            autoCapitalize="characters"
          />
        ) : (
          <CodeInput ref={inputRef} label="Code" value={code} onChange={setCode} />
        )}
        <Checkbox
          label="Trust this device for 30 days"
          checked={rememberDevice}
          onChange={setRememberDevice}
        />
        <Button type="submit" size="lg" fullWidth loading={submit.pending} leftIcon={ShieldCheck}>
          Verify and sign in
        </Button>
      </form>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 text-[15px]">
        <button type="button" className="text-muted hover:text-white" onClick={onBack}>
          ← Back
        </button>
        <div className="flex gap-5">
          {mfa.method === 'sms' && !recovery && (
            <button
              type="button"
              className="font-medium text-primary disabled:text-subtle"
              disabled={left > 0 || resend.pending}
              onClick={resend.run}
            >
              {left > 0 ? `Resend in ${left}s` : 'Resend code'}
            </button>
          )}
          <button
            type="button"
            className="font-medium text-primary"
            onClick={() => {
              setRecovery((r) => !r);
              setCode('');
            }}
          >
            {recovery ? 'Use a 6-digit code' : 'Use a recovery code'}
          </button>
        </div>
      </div>
    </>
  );
}

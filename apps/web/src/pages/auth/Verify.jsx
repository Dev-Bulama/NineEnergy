import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Mail, Smartphone, CheckCircle2 } from 'lucide-react';
import { maskEmail, maskPhone } from '@nine/shared/phone';
import { Button, Callout } from '../../components/ui/index.js';
import { CodeInput, useCountdown } from '../../components/auth/fields.jsx';
import { AuthHeading } from '../../components/auth/AuthLayout.jsx';
import { api } from '../../lib/api.js';
import { useAuth, safeNext } from '../../lib/auth.jsx';
import { useSubmit } from '../../lib/useSubmit.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';
import { cn } from '../../lib/cn.js';

/** Verify email, then phone (codes were sent at signup). */
export default function Verify() {
  useDocumentMeta('Verify your account | The Nine Energy');
  const { user, setUser, logout } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const next = safeNext(params.get('next'));

  useEffect(() => {
    if (user && !user.needsVerification) navigate(next, { replace: true });
  }, [user, next, navigate]);
  if (!user) return null;

  const step = user.emailVerified ? 'phone' : 'email';
  return (
    <>
      <AuthHeading
        title="Verify your account"
        subtitle="This keeps your wallet safe and lets us send your receipts and tokens."
      />
      <ol className="mb-8 grid grid-cols-2 gap-3" aria-label="Verification steps">
        <StepPill done={user.emailVerified} active={step === 'email'} icon={Mail} label="Email" />
        <StepPill
          done={user.phoneVerified}
          active={step === 'phone'}
          icon={Smartphone}
          label="Phone"
        />
      </ol>
      <CodeStep
        key={step}
        kind={step}
        destination={step === 'email' ? maskEmail(user.email) : maskPhone(user.phone)}
        onVerified={setUser}
      />
      <button
        type="button"
        onClick={async () => {
          await logout();
          navigate('/login');
        }}
        className="mt-8 w-full text-center text-[15px] text-muted hover:text-white"
      >
        Not you? Sign out
      </button>
    </>
  );
}

function StepPill({ done, active, icon: Icon, label }) {
  return (
    <li
      aria-current={active ? 'step' : undefined}
      className={cn(
        'flex items-center gap-2.5 rounded-input border px-4 py-3 font-heading text-[15px] font-medium',
        done
          ? 'border-success/40 bg-success/10 text-white'
          : active
            ? 'border-primary bg-primary/10 text-white'
            : 'border-line text-muted',
      )}
    >
      {done ? (
        <CheckCircle2 className="h-5 w-5 text-success" aria-hidden />
      ) : (
        <Icon className="h-5 w-5 text-primary" aria-hidden />
      )}
      {label}
      <span className="sr-only">{done ? '(verified)' : active ? '(current step)' : ''}</span>
    </li>
  );
}

function CodeStep({ kind, destination, onVerified }) {
  const [code, setCode] = useState('');
  const [left, setLeft] = useCountdown(60);
  const [sent, setSent] = useState(false);
  const verify = useSubmit(async (e) => {
    e.preventDefault();
    const res = await api(`/auth/verify/${kind}`, { method: 'POST', body: { code } });
    onVerified(res.user);
  });
  const resend = useSubmit(async () => {
    const r = await api(`/auth/verify/${kind}/send`, { method: 'POST' });
    setLeft(r.resendIn);
    setSent(true);
    setCode('');
  });
  const err = verify.error || resend.error;
  return (
    <form onSubmit={verify.run} noValidate className="space-y-5">
      <p className="text-[16px] text-white/90">
        Enter the 6-digit code we sent to <strong className="text-white">{destination}</strong>.
      </p>
      {err && <Callout tone="danger">{err.message}</Callout>}
      {sent && !err && <Callout tone="success">A new code is on its way.</Callout>}
      <CodeInput
        label={kind === 'email' ? 'Email code' : 'SMS code'}
        value={code}
        onChange={setCode}
        autoFocus
      />
      <Button
        type="submit"
        size="lg"
        fullWidth
        loading={verify.pending}
        disabled={code.length !== 6}
      >
        {kind === 'email' ? 'Verify email' : 'Verify phone'}
      </Button>
      <p className="text-center text-[15px] text-muted">
        Didn’t get it?{' '}
        <button
          type="button"
          className="font-semibold text-primary disabled:text-subtle"
          disabled={left > 0 || resend.pending}
          onClick={resend.run}
        >
          {left > 0 ? `Resend in ${left}s` : 'Resend code'}
        </button>
      </p>
    </form>
  );
}

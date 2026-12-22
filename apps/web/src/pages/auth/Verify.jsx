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

/**
 * Verify the contact details this site requires (Admin › Settings › Security): one tab each,
 * in any order. A verified tab shows a tick; the next one opens by itself.
 */
export default function Verify() {
  useDocumentMeta('Verify your account | The Nine Energy');
  const { user, setUser, logout } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const next = safeNext(params.get('next'));
  const [chosen, setChosen] = useState(null);
  // The code box takes focus when the page opens or a step finishes, not on a tab switch
  // (keyboard users stay on the tabs).
  const [focusCode, setFocusCode] = useState(true);

  useEffect(() => {
    if (user && !user.needsVerification) navigate(next, { replace: true });
  }, [user, next, navigate]);
  if (!user) return null;

  const required = user.verificationRequired || { email: true, phone: true };
  const done = { email: user.emailVerified, phone: user.phoneVerified };
  const kinds = ['email', 'phone'].filter((k) => required[k]);
  const firstOpen = kinds.find((k) => !done[k]) || kinds[0];
  const tab = chosen && kinds.includes(chosen) && !done[chosen] ? chosen : firstOpen;
  if (!tab) return null;
  const onKey = (e) => {
    const i = kinds.indexOf(tab);
    const to =
      e.key === 'ArrowRight'
        ? kinds[(i + 1) % kinds.length]
        : e.key === 'ArrowLeft'
          ? kinds[(i - 1 + kinds.length) % kinds.length]
          : null;
    if (!to) return;
    e.preventDefault();
    setFocusCode(false);
    setChosen(to);
    document.getElementById(`verify-tab-${to}`)?.focus();
  };

  return (
    <>
      <AuthHeading
        title="Verify your account"
        subtitle="This keeps your wallet safe and lets us send your receipts and tokens."
      />
      {kinds.length > 1 && (
        <div
          role="tablist"
          aria-label="What to verify"
          className="mb-8 grid grid-cols-2 gap-3"
          onKeyDown={onKey}
        >
          {kinds.map((k) => (
            <VerifyTab
              key={k}
              kind={k}
              selected={tab === k}
              done={done[k]}
              onSelect={() => {
                setFocusCode(false);
                setChosen(k);
              }}
            />
          ))}
        </div>
      )}
      <div
        role={kinds.length > 1 ? 'tabpanel' : undefined}
        id={`verify-panel-${tab}`}
        aria-labelledby={kinds.length > 1 ? `verify-tab-${tab}` : undefined}
      >
        <CodeStep
          key={tab}
          kind={tab}
          destination={tab === 'email' ? maskEmail(user.email) : maskPhone(user.phone)}
          autoFocus={focusCode}
          onVerified={(u) => {
            setFocusCode(true);
            setChosen(null);
            setUser(u);
          }}
        />
      </div>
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

const TAB = { email: ['Email', Mail], phone: ['Phone', Smartphone] };

function VerifyTab({ kind, selected, done, onSelect }) {
  const [label, Icon] = TAB[kind];
  return (
    <button
      type="button"
      role="tab"
      id={`verify-tab-${kind}`}
      aria-selected={selected}
      aria-controls={`verify-panel-${kind}`}
      tabIndex={selected ? 0 : -1}
      disabled={done}
      onClick={onSelect}
      className={cn(
        'flex items-center gap-2.5 rounded-input border px-4 py-3 text-left font-heading text-[15px] font-medium transition-colors',
        done
          ? 'cursor-default border-success/40 bg-success/10 text-white'
          : selected
            ? 'border-primary bg-primary/10 text-white'
            : 'border-line text-muted hover:border-line-strong hover:text-white',
      )}
    >
      {done ? (
        <CheckCircle2 className="h-5 w-5 text-success" aria-hidden />
      ) : (
        <Icon className="h-5 w-5 text-primary" aria-hidden />
      )}
      {label}
      {done && <span className="sr-only">(verified)</span>}
    </button>
  );
}

function CodeStep({ kind, destination, onVerified, autoFocus = true }) {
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
        autoFocus={autoFocus}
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

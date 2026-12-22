import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Phone, User, Gift } from 'lucide-react';
import { Button, Input, Callout, Modal } from '../ui/index.js';
import { Checkbox } from './fields.jsx';
import { api } from '../../lib/api.js';
import { useSubmit } from '../../lib/useSubmit.js';
import { useTheme } from '../../lib/theme.js';

const GIS_SRC = 'https://accounts.google.com/gsi/client';
let gisPromise = null;

/** Loads Google Identity Services once per page. */
function loadGis() {
  if (window.google?.accounts?.id) return Promise.resolve(window.google);
  gisPromise ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = GIS_SRC;
    s.async = true;
    s.onload = () => resolve(window.google);
    s.onerror = () => {
      gisPromise = null;
      reject(new Error('Google sign-in couldn’t load.'));
    };
    document.head.appendChild(s);
  });
  return gisPromise;
}

/**
 * "Continue with Google" (only when an admin has turned it on). Existing customers are signed
 * straight in (or sent to two-step sign-in); new ones add a phone number on one short step.
 */
export default function GoogleSignIn({
  clientId,
  onSignedIn,
  onMfa,
  referralCode = '',
  remember = true,
}) {
  const box = useRef(null);
  const { theme } = useTheme();
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(null); // { credential, profile }
  const handlers = useRef({ onSignedIn, onMfa, remember });
  handlers.current = { onSignedIn, onMfa, remember };

  useEffect(() => {
    let cancelled = false;
    loadGis()
      .then((google) => {
        if (cancelled || !box.current) return;
        google.accounts.id.initialize({
          client_id: clientId,
          ux_mode: 'popup',
          auto_select: false,
          cancel_on_tap_outside: true,
          callback: async ({ credential }) => {
            setError(null);
            try {
              const res = await api('/auth/google', {
                method: 'POST',
                body: { credential, remember: handlers.current.remember },
              });
              if (res.needsPhone) setPending({ credential, profile: res.profile });
              else if (res.mfaRequired) handlers.current.onMfa?.(res);
              else await handlers.current.onSignedIn(res.user);
            } catch (err) {
              setError(err.message);
            }
          },
        });
        box.current.replaceChildren();
        google.accounts.id.renderButton(box.current, {
          type: 'standard',
          theme: theme === 'light' ? 'outline' : 'filled_black',
          size: 'large',
          text: 'continue_with',
          shape: 'pill',
          logo_alignment: 'center',
          width: Math.min(400, box.current.offsetWidth || 400),
        });
      })
      .catch((err) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, [clientId, theme]);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 text-sm text-muted" aria-hidden>
        <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
      </div>
      <div ref={box} className="flex min-h-[44px] justify-center" data-testid="google-button" />
      {error && <Callout tone="danger">{error}</Callout>}
      {pending && (
        <FinishGoogleSignup
          {...pending}
          referralCode={referralCode}
          onClose={() => setPending(null)}
          onDone={(user) => {
            setPending(null);
            return onSignedIn(user);
          }}
        />
      )}
    </div>
  );
}

function FinishGoogleSignup({ credential, profile, referralCode, onClose, onDone }) {
  const [form, setForm] = useState({
    firstName: profile.firstName || '',
    lastName: profile.lastName || '',
    phone: '',
    referralCode,
    acceptTerms: false,
  });
  const submit = useSubmit(async (e) => {
    e?.preventDefault();
    const res = await api('/auth/google', {
      method: 'POST',
      body: { credential, ...form, referralCode: form.referralCode || undefined },
    });
    await onDone(res.user);
  });
  const set = (k) => (e) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    submit.clearField(k);
  };
  const f = submit.fields;
  return (
    <Modal
      open
      size="md"
      onClose={() => !submit.pending && onClose()}
      title="Finish signing up"
      description={`Signing up as ${profile.email}. We just need your phone number.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submit.pending}>
            Cancel
          </Button>
          <Button loading={submit.pending} onClick={() => submit.run()}>
            Create account
          </Button>
        </>
      }
    >
      <form onSubmit={submit.run} noValidate className="space-y-4">
        {submit.error && !Object.keys(f).length && (
          <Callout tone="danger">{submit.error.message}</Callout>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="First name"
            leftIcon={User}
            autoComplete="given-name"
            value={form.firstName}
            onChange={set('firstName')}
            error={f.firstName}
            required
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
          label="Phone number"
          type="tel"
          leftIcon={Phone}
          autoComplete="tel-national"
          inputMode="tel"
          placeholder="0801 234 5678"
          value={form.phone}
          onChange={set('phone')}
          error={f.phone}
          hint="Nigerian mobile number, for receipts and account security."
          required
          autoFocus
        />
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
          <Link to="/terms" target="_blank" className="font-medium text-primary hover:underline">
            Terms of Service
          </Link>{' '}
          and{' '}
          <Link to="/privacy" target="_blank" className="font-medium text-primary hover:underline">
            Privacy Policy
          </Link>
          .
        </Checkbox>
        <button type="submit" hidden aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ShieldCheck,
  Smartphone,
  KeyRound,
  Lock,
  Monitor,
  LogOut,
  Copy,
  Download,
  CheckCircle2,
  XCircle,
  Fingerprint,
  Trash2,
} from 'lucide-react';
import { browserSupportsWebAuthn, startRegistration } from '@simplewebauthn/browser';
import { cancelled } from '../../components/auth/PasskeySignIn.jsx';
import {
  Card,
  Button,
  Callout,
  Modal,
  Badge,
  Skeleton,
  useToast,
} from '../../components/ui/index.js';
import { PasswordInput, CodeInput, useCountdown } from '../../components/auth/fields.jsx';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useSubmit } from '../../lib/useSubmit.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';

export function Section({ id, icon: Icon, title, description, action, children }) {
  return (
    <Card as="section" id={id} aria-labelledby={`${id}-h`} className="scroll-mt-24">
      <div className="flex flex-wrap items-start gap-4">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-primary/15 text-primary">
          <Icon className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id={`${id}-h`} className="font-heading text-lg font-semibold">
            {title}
          </h2>
          {description && <p className="mt-1 text-[15px] text-muted">{description}</p>}
        </div>
        {action}
      </div>
      {children && <div className="mt-5">{children}</div>}
    </Card>
  );
}

const fmt = (d) =>
  d ? new Date(d).toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' }) : '—';

export default function Security() {
  useDocumentMeta('Security settings | The Nine Energy');
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="font-heading text-3xl font-bold">Security</h1>
        <p className="mt-2 text-muted">Manage how you sign in and approve payments.</p>
      </div>
      <TwoFactorSection />
      <PasskeysSection />
      <PinSection />
      <PasswordSection />
      <SessionsSection />
      <HistorySection />
    </div>
  );
}

// ── Passkeys ────────────────────────────────────────────────────────────────
function PasskeysSection() {
  const qc = useQueryClient();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const supported = typeof window !== 'undefined' && browserSupportsWebAuthn();
  const q = useQuery({ queryKey: ['passkeys'], queryFn: () => api('/account/passkeys') });
  const items = q.data?.items || [];
  const add = useSubmit(async (e) => {
    e?.preventDefault();
    const options = await api('/account/passkeys/options', {
      method: 'POST',
      body: { password },
    });
    let response;
    try {
      response = await startRegistration({ optionsJSON: options });
    } catch (err) {
      if (cancelled(err)) return null;
      if (err?.name === 'InvalidStateError')
        throw new Error('This device already has a passkey for your account.');
      throw new Error('This browser couldn’t create a passkey. Try another browser or device.');
    }
    await api('/account/passkeys', { method: 'POST', body: { response } });
    await qc.invalidateQueries({ queryKey: ['passkeys'] });
    toast.success('Passkey added. Next time, sign in with your fingerprint or face.');
    setOpen(false);
    setPassword('');
    return true;
  });
  const remove = useSubmit(async (p) => {
    await api(`/account/passkeys/${p.id}`, { method: 'DELETE' });
    await qc.invalidateQueries({ queryKey: ['passkeys'] });
    toast.success(`Removed ${p.name}`);
  });
  const start = () => (q.data?.passwordRequired ? setOpen(true) : add.run());
  return (
    <>
      <Section
        id="passkeys"
        icon={Fingerprint}
        title="Fingerprint and face sign-in"
        description="Sign in with a passkey: your fingerprint, face or screen lock on this device, instead of your password."
        action={
          supported && (
            <Button size="sm" variant="secondary" loading={add.pending && !open} onClick={start}>
              Add a passkey
            </Button>
          )
        }
      >
        {!supported && (
          <Callout tone="info">
            This browser doesn’t support passkeys. Try Chrome, Safari or Edge on a recent phone or
            computer.
          </Callout>
        )}
        {add.error && !open && <Callout tone="danger">{add.error.message}</Callout>}
        {q.isPending ? (
          <Skeleton className="h-12" />
        ) : items.length === 0 ? (
          <p className="text-[15px] text-muted">No passkeys yet.</p>
        ) : (
          <ul className="divide-y divide-line" aria-label="Your passkeys">
            {items.map((p) => (
              <li key={p.id} className="flex items-center gap-4 py-3">
                <Fingerprint className="h-5 w-5 text-muted" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {p.name}
                    {p.synced && (
                      <Badge tone="neutral" className="ml-2">
                        Synced
                      </Badge>
                    )}
                  </p>
                  <p className="text-sm text-muted">
                    Added {fmt(p.createdAt)}
                    {p.lastUsedAt ? ` · last used ${fmt(p.lastUsedAt)}` : ' · not used yet'}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  leftIcon={Trash2}
                  aria-label={`Remove ${p.name}`}
                  loading={remove.pending}
                  onClick={() => remove.run(p)}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Modal open={open} onClose={() => !add.pending && setOpen(false)} title="Add a passkey">
        <form onSubmit={add.run} noValidate className="space-y-5">
          <p className="text-[15px] text-muted">
            Confirm your password. Your browser will then ask for your fingerprint, face or screen
            lock.
          </p>
          {add.error && !Object.values(add.fields).some(Boolean) && (
            <Callout tone="danger">{add.error.message}</Callout>
          )}
          <PasswordInput
            label="Password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              add.clearField('password');
            }}
            error={add.fields.password}
            required
            autoFocus
          />
          <Button type="submit" fullWidth leftIcon={Fingerprint} loading={add.pending}>
            Continue
          </Button>
        </form>
      </Modal>
    </>
  );
}

// ── Password ────────────────────────────────────────────────────────────────
function PasswordSection() {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ currentPassword: '', newPassword: '' });
  const submit = useSubmit(async (e) => {
    e.preventDefault();
    const r = await api('/account/password', { method: 'POST', body: form });
    toast.success(r.message);
    setOpen(false);
    setForm({ currentPassword: '', newPassword: '' });
  });
  return (
    <>
      <Section
        id="password"
        icon={Lock}
        title="Password"
        description="Changing it signs you out on your other devices."
        action={
          <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
            Change password
          </Button>
        }
      />
      <Modal open={open} onClose={() => setOpen(false)} title="Change password">
        <form onSubmit={submit.run} noValidate className="space-y-5">
          {submit.error && !Object.values(submit.fields).some(Boolean) && (
            <Callout tone="danger">{submit.error.message}</Callout>
          )}
          <PasswordInput
            label="Current password"
            autoComplete="current-password"
            value={form.currentPassword}
            onChange={(e) => setForm((f) => ({ ...f, currentPassword: e.target.value }))}
            error={submit.fields.currentPassword}
            required
          />
          <PasswordInput
            label="New password"
            autoComplete="new-password"
            value={form.newPassword}
            onChange={(e) => setForm((f) => ({ ...f, newPassword: e.target.value }))}
            error={submit.fields.newPassword}
            hint="At least 8 characters, with a letter and a number."
            required
          />
          <Button type="submit" fullWidth loading={submit.pending}>
            Update password
          </Button>
        </form>
      </Modal>
    </>
  );
}

// ── Two-factor ──────────────────────────────────────────────────────────────
function RecoveryCodes({ codes, onDone }) {
  const toast = useToast();
  const text = codes.join('\n');
  return (
    <div className="space-y-5">
      <Callout tone="warning">
        Save these recovery codes somewhere safe. Each works once if you lose access to your phone.
        They won’t be shown again.
      </Callout>
      <ul
        className="grid grid-cols-2 gap-2 rounded-input border border-line bg-surface-2 p-4 font-mono text-[15px]"
        aria-label="Recovery codes"
      >
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-3">
        <Button
          variant="secondary"
          size="sm"
          leftIcon={Copy}
          onClick={async () => {
            await navigator.clipboard?.writeText(text);
            toast.success('Recovery codes copied');
          }}
        >
          Copy
        </Button>
        <Button
          variant="secondary"
          size="sm"
          leftIcon={Download}
          onClick={() => {
            const a = document.createElement('a');
            a.href = URL.createObjectURL(
              new Blob([`The Nine Energy recovery codes\n\n${text}\n`], { type: 'text/plain' }),
            );
            a.download = 'nine-energy-recovery-codes.txt';
            a.click();
          }}
        >
          Download
        </Button>
        <Button size="sm" className="ml-auto" onClick={onDone}>
          I’ve saved them
        </Button>
      </div>
    </div>
  );
}

function TwoFactorSection() {
  const { user, refetch } = useAuth();
  const [mode, setMode] = useState(null); // 'totp' | 'sms' | 'disable' | 'codes'
  const close = () => {
    setMode(null);
    refetch();
  };
  const on = user.twoFactorMethod !== 'none';
  return (
    <Section
      id="two-factor"
      icon={ShieldCheck}
      title="Two-step verification"
      description={
        on
          ? `On — ${user.twoFactorMethod === 'totp' ? 'authenticator app' : 'SMS code'}. ${user.recoveryCodesLeft} recovery codes left.`
          : 'Ask for a code from your phone when you sign in on a new device.'
      }
      action={on ? <Badge tone="success">On</Badge> : <Badge>Off</Badge>}
    >
      <div className="flex flex-wrap gap-3">
        {!on && (
          <>
            <Button size="sm" leftIcon={ShieldCheck} onClick={() => setMode('totp')}>
              Use authenticator app
            </Button>
            <Button
              size="sm"
              variant="secondary"
              leftIcon={Smartphone}
              onClick={() => setMode('sms')}
              disabled={!user.phoneVerified}
            >
              Use SMS codes
            </Button>
          </>
        )}
        {on && (
          <>
            <Button size="sm" variant="secondary" onClick={() => setMode('codes')}>
              New recovery codes
            </Button>
            {!user.isStaff && (
              <Button
                size="sm"
                variant="ghost"
                className="text-danger"
                onClick={() => setMode('disable')}
              >
                Turn off
              </Button>
            )}
          </>
        )}
      </div>
      {user.isStaff && on && (
        <p className="mt-3 text-sm text-muted">
          Staff accounts must keep two-step verification on.
        </p>
      )}
      <Modal open={mode === 'totp'} onClose={close} title="Set up authenticator app">
        {mode === 'totp' && <TotpSetup onDone={close} />}
      </Modal>
      <Modal open={mode === 'sms'} onClose={close} title="Set up SMS codes">
        {mode === 'sms' && <SmsSetup onDone={close} />}
      </Modal>
      <Modal open={mode === 'disable'} onClose={close} title="Turn off two-step verification">
        {mode === 'disable' && <Disable2fa method={user.twoFactorMethod} onDone={close} />}
      </Modal>
      <Modal open={mode === 'codes'} onClose={close} title="New recovery codes">
        {mode === 'codes' && <RegenerateCodes onDone={close} />}
      </Modal>
    </Section>
  );
}

/** Also used by the admin enrolment screen. */
export function TotpSetup({ onDone }) {
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState(null);
  const setup = useQuery({
    queryKey: ['totp-setup'],
    queryFn: () => api('/account/2fa/totp/setup', { method: 'POST' }),
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
  const enable = useSubmit(async (e) => {
    e.preventDefault();
    const r = await api('/account/2fa/totp/enable', { method: 'POST', body: { code } });
    setCodes(r.recoveryCodes);
  });
  if (codes) return <RecoveryCodes codes={codes} onDone={onDone} />;
  if (setup.isPending) return <Skeleton className="h-64" />;
  if (setup.error) return <Callout tone="danger">{setup.error.message}</Callout>;
  return (
    <form onSubmit={enable.run} noValidate className="space-y-5">
      <ol className="list-decimal space-y-2 pl-5 text-[15px] text-white/90">
        <li>Open Google Authenticator, Microsoft Authenticator or 1Password.</li>
        <li>Scan this QR code, or enter the key manually.</li>
        <li>Type the 6-digit code it shows.</li>
      </ol>
      <div className="flex flex-col items-center gap-3">
        <img
          src={setup.data.qrDataUrl}
          alt="QR code for your authenticator app"
          width="200"
          height="200"
          className="rounded-lg bg-white p-2"
        />
        <code
          className="break-all rounded-lg bg-surface-2 px-3 py-2 text-center text-sm tracking-wider"
          aria-label="Setup key"
        >
          {setup.data.secret.match(/.{1,4}/g).join(' ')}
        </code>
      </div>
      {enable.error && <Callout tone="danger">{enable.error.message}</Callout>}
      <CodeInput label="6-digit code" value={code} onChange={setCode} />
      <Button type="submit" fullWidth loading={enable.pending} disabled={code.length !== 6}>
        Turn on
      </Button>
    </form>
  );
}

function SmsSetup({ onDone }) {
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(null);
  const [codes, setCodes] = useState(null);
  const [left, setLeft] = useCountdown(0);
  const send = useSubmit(async () => {
    const r = await api('/account/2fa/sms/send', { method: 'POST' });
    setSent(r.destination);
    setLeft(r.resendIn);
  });
  const enable = useSubmit(async (e) => {
    e.preventDefault();
    const r = await api('/account/2fa/sms/enable', { method: 'POST', body: { code } });
    setCodes(r.recoveryCodes);
  });
  if (codes) return <RecoveryCodes codes={codes} onDone={onDone} />;
  const err = send.error || enable.error;
  return (
    <form onSubmit={enable.run} noValidate className="space-y-5">
      <p className="text-[15px] text-white/90">
        We’ll text a code to your verified phone number each time you sign in on a new device.
      </p>
      {err && <Callout tone="danger">{err.message}</Callout>}
      {!sent ? (
        <Button fullWidth onClick={send.run} loading={send.pending}>
          Send code
        </Button>
      ) : (
        <>
          <p className="text-[15px]">
            Code sent to <strong>{sent}</strong>.
          </p>
          <CodeInput label="6-digit code" value={code} onChange={setCode} autoFocus />
          <Button type="submit" fullWidth loading={enable.pending} disabled={code.length !== 6}>
            Turn on
          </Button>
          <button
            type="button"
            className="w-full text-center text-[15px] font-medium text-primary disabled:text-subtle"
            disabled={left > 0}
            onClick={send.run}
          >
            {left > 0 ? `Resend in ${left}s` : 'Resend code'}
          </button>
        </>
      )}
    </form>
  );
}

function Disable2fa({ method, onDone }) {
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const send = useSubmit(async () => {
    await api('/account/2fa/sms/send', { method: 'POST' });
    setSent(true);
  });
  const submit = useSubmit(async (e) => {
    e.preventDefault();
    await api('/account/2fa/disable', { method: 'POST', body: { password, code } });
    toast.success('Two-step verification is off');
    onDone();
  });
  const err = submit.error || send.error;
  return (
    <form onSubmit={submit.run} noValidate className="space-y-5">
      <Callout tone="warning">Your account will be protected by your password only.</Callout>
      {err && <Callout tone="danger">{err.message}</Callout>}
      <PasswordInput
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        error={submit.fields.password}
        required
      />
      {method === 'sms' && !sent ? (
        <Button variant="secondary" fullWidth onClick={send.run} loading={send.pending}>
          Text me a code
        </Button>
      ) : (
        <CodeInput
          label={method === 'totp' ? 'Code from your authenticator app' : 'SMS code'}
          value={code}
          onChange={setCode}
        />
      )}
      <Button
        type="submit"
        variant="danger"
        fullWidth
        loading={submit.pending}
        disabled={code.length !== 6 || !password}
      >
        Turn off
      </Button>
    </form>
  );
}

function RegenerateCodes({ onDone }) {
  const [password, setPassword] = useState('');
  const [codes, setCodes] = useState(null);
  const submit = useSubmit(async (e) => {
    e.preventDefault();
    setCodes(
      (await api('/account/2fa/recovery-codes', { method: 'POST', body: { password } }))
        .recoveryCodes,
    );
  });
  if (codes) return <RecoveryCodes codes={codes} onDone={onDone} />;
  return (
    <form onSubmit={submit.run} noValidate className="space-y-5">
      <p className="text-[15px] text-white/90">Your old recovery codes will stop working.</p>
      {submit.error && <Callout tone="danger">{submit.error.message}</Callout>}
      <PasswordInput
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        error={submit.fields.password}
        required
      />
      <Button type="submit" fullWidth loading={submit.pending} disabled={!password}>
        Generate new codes
      </Button>
    </form>
  );
}

// ── PIN ─────────────────────────────────────────────────────────────────────
function PinField({ label, value, onChange, error, autoFocus }) {
  return (
    <CodeInput
      label={label}
      value={value}
      onChange={(v) => onChange(v.slice(0, 4))}
      error={error}
      autoFocus={autoFocus}
      type="password"
      maxLength={4}
      pattern="\d{4}"
      autoComplete="off"
      placeholder="••••"
    />
  );
}

function PinSection() {
  const { user, refetch } = useAuth();
  const [mode, setMode] = useState(null);
  const close = () => {
    setMode(null);
    refetch();
  };
  const blocked = user.needsVerification;
  return (
    <Section
      id="pin"
      icon={KeyRound}
      title="Transaction PIN"
      description={
        user.hasPin
          ? 'Your 4-digit PIN approves purchases and wallet transfers.'
          : 'Set a 4-digit PIN to approve purchases.'
      }
      action={
        user.hasPin ? <Badge tone="success">Set</Badge> : <Badge tone="warning">Not set</Badge>
      }
    >
      {blocked && (
        <Callout tone="warning" className="mb-4">
          Verify your email and phone first.
        </Callout>
      )}
      <div className="flex flex-wrap gap-3">
        {!user.hasPin ? (
          <Button size="sm" onClick={() => setMode('set')} disabled={blocked}>
            Set PIN
          </Button>
        ) : (
          <>
            <Button size="sm" variant="secondary" onClick={() => setMode('change')}>
              Change PIN
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setMode('reset')}>
              Forgot PIN?
            </Button>
          </>
        )}
      </div>
      <Modal open={mode === 'set'} onClose={close} title="Set transaction PIN">
        {mode === 'set' && <SetPin onDone={close} />}
      </Modal>
      <Modal open={mode === 'change'} onClose={close} title="Change PIN">
        {mode === 'change' && <ChangePin onDone={close} />}
      </Modal>
      <Modal open={mode === 'reset'} onClose={close} title="Reset PIN">
        {mode === 'reset' && <ResetPin onDone={close} />}
      </Modal>
    </Section>
  );
}

function SetPin({ onDone }) {
  const toast = useToast();
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const [password, setPassword] = useState('');
  const submit = useSubmit(async (e) => {
    e.preventDefault();
    if (pin !== confirm) {
      const err = new Error('PINs don’t match.');
      err.fields = { confirm: 'PINs don’t match' };
      throw err;
    }
    await api('/account/pin', { method: 'POST', body: { pin, password } });
    toast.success('Transaction PIN set');
    onDone();
  });
  return (
    <form onSubmit={submit.run} noValidate className="space-y-5">
      {submit.error && !submit.fields.confirm && !submit.fields.pin && (
        <Callout tone="danger">{submit.error.message}</Callout>
      )}
      <PinField label="New PIN" value={pin} onChange={setPin} error={submit.fields.pin} autoFocus />
      <PinField
        label="Confirm PIN"
        value={confirm}
        onChange={setConfirm}
        error={submit.fields.confirm}
      />
      <PasswordInput
        label="Account password"
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        error={submit.fields.password}
      />
      <p className="text-sm text-muted">
        Avoid easy PINs like 1234 or 1111. Never share your PIN — our staff will never ask for it.
      </p>
      <Button
        type="submit"
        fullWidth
        loading={submit.pending}
        disabled={pin.length !== 4 || confirm.length !== 4 || !password}
      >
        Set PIN
      </Button>
    </form>
  );
}

function ChangePin({ onDone }) {
  const toast = useToast();
  const [currentPin, setCurrent] = useState('');
  const [pin, setPin] = useState('');
  const submit = useSubmit(async (e) => {
    e.preventDefault();
    await api('/account/pin', { method: 'PUT', body: { currentPin, pin } });
    toast.success('PIN changed');
    onDone();
  });
  const left = submit.error?.details?.attemptsLeft;
  return (
    <form onSubmit={submit.run} noValidate className="space-y-5">
      {submit.error && !submit.fields.pin && (
        <Callout tone="danger">
          {submit.error.message}
          {left != null && ` ${left} attempt${left === 1 ? '' : 's'} left.`}
        </Callout>
      )}
      <PinField label="Current PIN" value={currentPin} onChange={setCurrent} autoFocus />
      <PinField label="New PIN" value={pin} onChange={setPin} error={submit.fields.pin} />
      <Button
        type="submit"
        fullWidth
        loading={submit.pending}
        disabled={currentPin.length !== 4 || pin.length !== 4}
      >
        Change PIN
      </Button>
    </form>
  );
}

function ResetPin({ onDone }) {
  const toast = useToast();
  const [sent, setSent] = useState(null);
  const [code, setCode] = useState('');
  const [pin, setPin] = useState('');
  const send = useSubmit(async () =>
    setSent((await api('/account/pin/reset/send', { method: 'POST' })).destination),
  );
  const submit = useSubmit(async (e) => {
    e.preventDefault();
    await api('/account/pin/reset', { method: 'POST', body: { code, pin } });
    toast.success('PIN reset');
    onDone();
  });
  const err = send.error || submit.error;
  if (!sent) {
    return (
      <div className="space-y-5">
        <p className="text-[15px] text-white/90">
          We’ll text a code to your phone number to confirm it’s you.
        </p>
        {err && <Callout tone="danger">{err.message}</Callout>}
        <Button fullWidth onClick={send.run} loading={send.pending}>
          Send code
        </Button>
      </div>
    );
  }
  return (
    <form onSubmit={submit.run} noValidate className="space-y-5">
      <p className="text-[15px]">
        Code sent to <strong>{sent}</strong>.
      </p>
      {err && !submit.fields.pin && <Callout tone="danger">{err.message}</Callout>}
      <CodeInput label="SMS code" value={code} onChange={setCode} autoFocus />
      <PinField label="New PIN" value={pin} onChange={setPin} error={submit.fields.pin} />
      <Button
        type="submit"
        fullWidth
        loading={submit.pending}
        disabled={code.length !== 6 || pin.length !== 4}
      >
        Reset PIN
      </Button>
    </form>
  );
}

// ── Sessions & history ──────────────────────────────────────────────────────
function SessionsSection() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['sessions'], queryFn: () => api('/account/sessions') });
  const others = (q.data?.sessions || []).filter((s) => !s.current);
  const revoke = useSubmit(async (id) => {
    await api(`/account/sessions/${id}`, { method: 'DELETE' });
    await qc.invalidateQueries({ queryKey: ['sessions'] });
    toast.success('Signed out of that device');
  });
  const revokeAll = useSubmit(async () => {
    const r = await api('/account/sessions/revoke-others', { method: 'POST' });
    await qc.invalidateQueries({ queryKey: ['sessions'] });
    toast.success(`Signed out of ${r.revoked} other session${r.revoked === 1 ? '' : 's'}`);
  });
  return (
    <Section
      id="sessions"
      icon={Monitor}
      title="Where you’re signed in"
      description="Sign out of any device you don’t recognise."
      action={
        others.length > 0 && (
          <Button
            size="sm"
            variant="secondary"
            leftIcon={LogOut}
            loading={revokeAll.pending}
            onClick={revokeAll.run}
          >
            Sign out others
          </Button>
        )
      }
    >
      {q.isPending ? (
        <Skeleton className="h-20" />
      ) : (
        <ul className="divide-y divide-line">
          {q.data.sessions.map((s) => (
            <li key={s.id} className="flex items-center gap-4 py-3">
              {s.platform === 'web' ? (
                <Monitor className="h-5 w-5 text-muted" aria-hidden />
              ) : (
                <Smartphone className="h-5 w-5 text-muted" aria-hidden />
              )}
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {s.device}{' '}
                  {s.current && (
                    <Badge tone="success" className="ml-2">
                      This device
                    </Badge>
                  )}
                </p>
                <p className="text-sm text-muted">
                  {s.ip} · last active {fmt(s.lastActiveAt)}
                </p>
              </div>
              {!s.current && (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Sign out ${s.device}`}
                  onClick={() => revoke.run(s.id)}
                >
                  Sign out
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function HistorySection() {
  const q = useQuery({ queryKey: ['login-history'], queryFn: () => api('/account/login-history') });
  return (
    <Section id="history" icon={ShieldCheck} title="Recent sign-in activity">
      {q.isPending ? (
        <Skeleton className="h-20" />
      ) : (
        <ul className="divide-y divide-line">
          {q.data.items.map((h, i) => (
            <li key={i} className="flex items-center gap-3 py-3 text-[15px]">
              {h.success ? (
                <CheckCircle2 className="h-5 w-5 text-success" aria-label="Successful" />
              ) : (
                <XCircle className="h-5 w-5 text-danger" aria-label="Failed" />
              )}
              <span className="flex-1">
                {h.success
                  ? h.reason === 'signup'
                    ? 'Account created'
                    : 'Signed in'
                  : 'Failed sign-in'}{' '}
                · {h.device}
              </span>
              <span className="text-sm text-muted">{fmt(h.at)}</span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

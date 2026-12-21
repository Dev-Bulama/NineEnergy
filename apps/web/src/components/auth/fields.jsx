import { forwardRef, useEffect, useId, useRef, useState } from 'react';
import { Check, Eye, EyeOff, Lock } from 'lucide-react';
import { Input } from '../ui/index.js';
import { cn } from '../../lib/cn.js';

/** Password input with a show/hide toggle. */
export const PasswordInput = forwardRef(function PasswordInput(
  { label = 'Password', ...rest },
  ref,
) {
  const [show, setShow] = useState(false);
  return (
    <Input
      ref={ref}
      label={label}
      type={show ? 'text' : 'password'}
      leftIcon={Lock}
      rightSlot={
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          aria-label={show ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
          aria-pressed={show}
          className="rounded-full p-2 text-muted hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {show ? (
            <EyeOff className="h-5 w-5" aria-hidden />
          ) : (
            <Eye className="h-5 w-5" aria-hidden />
          )}
        </button>
      }
      {...rest}
    />
  );
});

/** Single 6-digit code field (paste- and SMS-autofill-friendly). */
export const CodeInput = forwardRef(function CodeInput(
  { label = 'Verification code', value, onChange, ...rest },
  ref,
) {
  return (
    <Input
      ref={ref}
      label={label}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="\d{6}"
      maxLength={6}
      placeholder="••••••"
      inputClassName="text-center font-heading text-2xl tracking-[0.5em] placeholder:tracking-[0.5em]"
      {...rest}
    />
  );
});

export function Checkbox({ label, checked, onChange, error, className, children, ...rest }) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="flex cursor-pointer items-start gap-3 text-[15px] text-muted">
        <span className="relative mt-0.5 inline-flex h-5 w-5 shrink-0">
          <input
            id={id}
            type="checkbox"
            checked={checked}
            onChange={(e) => onChange(e.target.checked)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-err` : undefined}
            className={cn(
              'peer h-5 w-5 cursor-pointer appearance-none rounded-md border-2 bg-surface-2 transition-colors checked:border-primary checked:bg-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70',
              error ? 'border-danger' : 'border-line-strong',
            )}
            {...rest}
          />
          <Check
            className="pointer-events-none absolute inset-0 m-auto hidden h-3.5 w-3.5 text-black peer-checked:block"
            strokeWidth={3.5}
            aria-hidden
          />
        </span>
        <span>{children ?? label}</span>
      </label>
      {error && (
        <p id={`${id}-err`} role="alert" className="mt-1 pl-8 text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

/** Seconds-remaining countdown for "Resend code in 0:42". */
export function useCountdown(initial = 0) {
  const [left, setLeft] = useState(initial);
  useEffect(() => {
    if (left <= 0) return undefined;
    const t = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  return [left, setLeft];
}

/**
 * Cloudflare Turnstile widget, rendered only when the server has a site key configured.
 * Calls onToken with the token (or '' when it expires).
 */
export function Turnstile({ siteKey, onToken }) {
  const el = useRef(null);
  useEffect(() => {
    if (!siteKey) return undefined;
    let widget;
    const render = () => {
      widget = window.turnstile?.render(el.current, {
        sitekey: siteKey,
        theme: 'dark',
        callback: onToken,
        'expired-callback': () => onToken(''),
      });
    };
    if (window.turnstile) render();
    else {
      const s = document.createElement('script');
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      s.async = true;
      s.onload = render;
      document.head.appendChild(s);
    }
    return () => widget && window.turnstile?.remove(widget);
  }, [siteKey, onToken]);
  return siteKey ? <div ref={el} className="min-h-[65px]" /> : null;
}

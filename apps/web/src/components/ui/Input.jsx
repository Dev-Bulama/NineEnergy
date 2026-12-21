import { forwardRef, useId } from 'react';
import { XCircle, ChevronDown } from 'lucide-react';
import { cn } from '../../lib/cn.js';

function Field({ id, label, required, hint, error, children, className }) {
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      {label && (
        <label htmlFor={id} className="font-heading text-[15px] font-medium text-white">
          {label}
          {required && (
            <span className="ml-1 text-flame" aria-hidden>
              *
            </span>
          )}
        </label>
      )}
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : (
        hint && (
          <p id={`${id}-hint`} className="text-sm text-muted">
            {hint}
          </p>
        )
      )}
    </div>
  );
}

const control =
  'h-[52px] w-full rounded-input border bg-surface-2 text-[17px] text-white placeholder:text-subtle transition-colors focus:outline-none focus:ring-2 focus:ring-primary/70 disabled:opacity-50';

/** Text input with label, left icon, clear button, hint and error (wired to aria-describedby). */
export const Input = forwardRef(function Input(
  {
    label,
    hint,
    error,
    required,
    leftIcon: LeftIcon,
    onClear,
    rightSlot,
    className,
    inputClassName,
    id,
    value,
    ...rest
  },
  ref,
) {
  const autoId = useId();
  const fid = id || autoId;
  const describedBy = error ? `${fid}-error` : hint ? `${fid}-hint` : undefined;
  return (
    <Field
      id={fid}
      label={label}
      required={required}
      hint={hint}
      error={error}
      className={className}
    >
      <div className="relative">
        {LeftIcon && (
          <LeftIcon
            className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted"
            aria-hidden
          />
        )}
        <input
          ref={ref}
          id={fid}
          value={value}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(
            control,
            error ? 'border-danger' : 'border-line hover:border-line-strong',
            LeftIcon ? 'pl-12' : 'pl-4',
            onClear || rightSlot ? 'pr-12' : 'pr-4',
            inputClassName,
          )}
          {...rest}
        />
        {onClear && value ? (
          <button
            type="button"
            onClick={onClear}
            aria-label={`Clear ${label || 'input'}`}
            className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted hover:text-white"
          >
            <XCircle className="h-5 w-5" aria-hidden />
          </button>
        ) : null}
        {rightSlot && <div className="absolute right-2 top-1/2 -translate-y-1/2">{rightSlot}</div>}
      </div>
    </Field>
  );
});

/** Native select styled like the DisCo picker (keeps native a11y + mobile pickers). */
export const Select = forwardRef(function Select(
  { label, hint, error, required, options = [], placeholder, leading, className, id, ...rest },
  ref,
) {
  const autoId = useId();
  const fid = id || autoId;
  return (
    <Field
      id={fid}
      label={label}
      required={required}
      hint={hint}
      error={error}
      className={className}
    >
      <div className="relative">
        {leading && (
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2">
            {leading}
          </span>
        )}
        <select
          ref={ref}
          id={fid}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${fid}-error` : hint ? `${fid}-hint` : undefined}
          className={cn(
            control,
            'appearance-none pr-12',
            leading ? 'pl-16' : 'pl-4',
            error ? 'border-danger' : 'border-line hover:border-line-strong',
          )}
          {...rest}
        >
          {placeholder && (
            <option value="" disabled>
              {placeholder}
            </option>
          )}
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDown
          className="pointer-events-none absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-white"
          aria-hidden
        />
      </div>
    </Field>
  );
});

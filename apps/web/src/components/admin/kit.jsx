import { forwardRef, useEffect, useId, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import { Button, Callout, Modal, Badge } from '../ui/index.js';
import { useSubmit } from '../../lib/useSubmit.js';
import { cn } from '../../lib/cn.js';

/** Page header for admin screens: optional back link, title, description and actions. */
export function AdminPage({ title, description, back, actions, children, className }) {
  return (
    <div className={cn('space-y-6', className)}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          {back && (
            <Link
              to={back.to}
              className="mb-1 inline-flex items-center gap-1 text-sm text-muted hover:text-white"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden />
              {back.label}
            </Link>
          )}
          <h1 className="font-heading text-2xl font-bold md:text-3xl">{title}</h1>
          {description && <p className="mt-1 text-[15px] text-muted">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  );
}

/** Route tabs (pill style), e.g. Users | KYC review | Deletion requests. */
export function NavTabs({ label, tabs }) {
  return (
    <nav aria-label={label} className="relative -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <ul className="flex min-w-max gap-2 border-b border-line pb-3">
        {tabs.map((t) => (
          <li key={t.to}>
            <NavLink
              to={t.to}
              end={t.end}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-2 rounded-full px-4 py-2 text-[15px] font-medium',
                  isActive ? 'bg-primary text-black' : 'text-white hover:bg-white/5',
                )
              }
            >
              {t.label}
              {t.count ? <Badge tone="count">{t.count}</Badge> : null}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** In-page tabs with proper tab semantics. */
export function Tabs({ label, value, onChange, tabs }) {
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap gap-2">
      {tabs.map((t) => (
        <button
          key={t.value}
          role="tab"
          type="button"
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={cn(
            'flex items-center gap-2 rounded-full border px-4 py-2 text-[15px] font-medium',
            value === t.value
              ? 'border-primary bg-primary/15 text-white'
              : 'border-line hover:border-line-strong',
          )}
        >
          {t.label}
          {t.count != null && <Badge tone={t.count ? 'count' : 'neutral'}>{t.count}</Badge>}
        </button>
      ))}
    </div>
  );
}

/** Previous / next with a "21–40 of 312" summary. */
export function Pagination({ page, pageSize, total, onPage }) {
  if (!total || total <= pageSize) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <nav
      aria-label="Pagination"
      className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm"
    >
      <span className="text-muted">
        {from.toLocaleString()}–{to.toLocaleString()} of {total.toLocaleString()}
      </span>
      <span className="flex gap-2">
        <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={page * pageSize >= total}
          onClick={() => onPage(page + 1)}
        >
          Next
        </Button>
      </span>
    </nav>
  );
}

/** Labelled multi-line input styled like <Input>. */
export const TextArea = forwardRef(function TextArea(
  { label, hint, error, required, className, inputClassName, id, rows = 3, ...rest },
  ref,
) {
  const auto = useId();
  const fid = id || auto;
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={fid} className="text-[15px] font-medium">
        {label}
        {required && (
          <span className="ml-1 text-flame" aria-hidden>
            *
          </span>
        )}
      </label>
      <textarea
        ref={ref}
        id={fid}
        rows={rows}
        required={required}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={error ? `${fid}-error` : hint ? `${fid}-hint` : undefined}
        className={cn(
          'w-full rounded-xl border bg-surface-2 px-4 py-3 text-base text-white placeholder:text-muted md:text-[15px] focus:outline-none focus:ring-2 focus:ring-primary/60',
          error ? 'border-danger' : 'border-line hover:border-line-strong',
          inputClassName,
        )}
        {...rest}
      />
      {error ? (
        <p id={`${fid}-error`} role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : (
        hint && (
          <p id={`${fid}-hint`} className="text-sm text-muted">
            {hint}
          </p>
        )
      )}
    </div>
  );
});

/**
 * Confirmation dialog for an admin action, with an optional (or required) reason.
 * `action`: { title, body, cta, tone?: 'danger', reason?: 'required'|'optional', reasonLabel?,
 * reasonHint?, run(reason) => Promise, details?: node }. Pass null to close.
 */
export function ActionModal({ action, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const submit = useSubmit(async () => {
    const out = await action.run(reason.trim());
    onDone?.(out, action);
    onClose();
    return out;
  });
  useEffect(() => {
    setReason('');
    submit.setError(null);
    submit.setFields({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [action]);
  const needsReason = action?.reason === 'required';
  const fieldError =
    submit.fields.reason || submit.fields.note || (submit.error && needsReason && !reason.trim());
  return (
    <Modal
      open={Boolean(action)}
      onClose={() => !submit.pending && onClose()}
      title={action?.title}
      description={action?.body}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submit.pending}>
            Cancel
          </Button>
          <Button
            variant={action?.tone === 'danger' ? 'danger' : 'primary'}
            loading={submit.pending}
            disabled={needsReason && reason.trim().length < 3}
            onClick={() => submit.run()}
          >
            {action?.cta}
          </Button>
        </>
      }
    >
      {action && (
        <div className="space-y-4">
          {submit.error && !Object.keys(submit.fields).length && (
            <Callout tone="danger">{submit.error.message}</Callout>
          )}
          {action.details}
          {action.reason && (
            <TextArea
              label={action.reasonLabel || (needsReason ? 'Reason' : 'Note (optional)')}
              hint={action.reasonHint}
              required={needsReason}
              value={reason}
              maxLength={255}
              onChange={(e) => setReason(e.target.value)}
              error={typeof fieldError === 'string' ? fieldError : undefined}
            />
          )}
        </div>
      )}
    </Modal>
  );
}

/** Label/value list used on detail pages. */
export function Facts({ items, className }) {
  return (
    <dl
      className={cn('grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-6 gap-y-2.5', className)}
    >
      {items.filter(Boolean).map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-[15px] text-muted">{k}</dt>
          <dd className="min-w-0 break-words text-right text-[15px] font-medium">{v ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

const USER_TONE = { active: 'success', suspended: 'warning', banned: 'danger', deleted: 'neutral' };
export function UserStatusBadge({ status }) {
  return (
    <Badge tone={USER_TONE[status] || 'neutral'} dot>
      {status.charAt(0).toUpperCase() + status.slice(1)}
    </Badge>
  );
}

/** Debounced value (search boxes). */
export function useDebounced(value, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** ISO time → value for <input type="datetime-local"> in Lagos time (UTC+1, no DST). */
export function toLagosInput(iso) {
  if (!iso) return '';
  return new Date(new Date(iso).getTime() + 3_600_000).toISOString().slice(0, 16);
}

/** <input type="datetime-local"> value read as Lagos time → ISO with offset, or null. */
export const fromLagosInput = (v) => (v ? `${v}:00+01:00` : null);

/** Naira text field value ↔ kobo. */
export const toKobo = (v) => (v === '' || v == null ? null : Math.round(Number(v) * 100));
export const fromKobo = (k) => (k == null ? '' : String(k / 100));

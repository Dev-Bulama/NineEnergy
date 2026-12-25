import { cn } from '../../lib/cn.js';

const TONES = {
  success: 'bg-success-strong text-snow',
  danger: 'bg-danger-strong text-snow',
  warning: 'bg-warning/20 text-warning ring-1 ring-inset ring-warning/40',
  info: 'bg-info/15 text-info ring-1 ring-inset ring-info/40',
  primary: 'bg-primary text-black',
  neutral: 'bg-surface-3 text-muted ring-1 ring-inset ring-line',
  count: 'bg-flame text-snow min-w-[1.25rem] h-5 px-1.5 justify-center text-[11px]',
};

/** Map a transaction status to a badge tone. */
export const STATUS_TONE = {
  successful: 'success',
  success: 'success',
  delivered: 'success',
  pending: 'warning',
  processing: 'info',
  initiated: 'neutral',
  failed: 'danger',
  reversed: 'neutral',
  approved: 'success',
  rejected: 'danger',
  verified: 'success',
  completed: 'success',
  cancelled: 'neutral',
  active: 'success',
  paused: 'warning',
  paid: 'success',
  new: 'info',
  reviewing: 'warning',
  shortlisted: 'info',
  interview: 'info',
  hired: 'success',
};

export function Badge({ tone = 'neutral', dot = false, className, children, ...rest }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold leading-5',
        TONES[tone],
        className,
      )}
      {...rest}
    >
      {dot && <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

const LABELS = { successful: 'Success', delivered: 'Success' };

export function StatusBadge({ status, className }) {
  const s = String(status || '').toLowerCase();
  const label = LABELS[s] || s.charAt(0).toUpperCase() + s.slice(1);
  return (
    <Badge tone={STATUS_TONE[s] || 'neutral'} className={className}>
      {label}
    </Badge>
  );
}

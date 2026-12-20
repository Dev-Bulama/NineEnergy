import { cn } from '../../lib/cn.js';

/** Shimmering placeholder. Hidden from assistive tech; wrap groups in aria-busy containers. */
export function Skeleton({ className, rounded = 'rounded-lg' }) {
  return (
    <span
      aria-hidden
      className={cn('relative block overflow-hidden bg-surface-3', rounded, className)}
    >
      <span className="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-white/[0.06] to-transparent" />
    </span>
  );
}

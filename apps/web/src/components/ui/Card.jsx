import { cn } from '../../lib/cn.js';

/** Dark surface card with the subtle inner border/sheen used across the mockups. */
export function Card({
  as: Comp = 'div',
  className,
  padded = true,
  interactive = false,
  children,
  ...rest
}) {
  return (
    <Comp
      className={cn(
        'rounded-card border border-line bg-surface-1 bg-card-sheen shadow-card',
        padded && 'p-5 md:p-6',
        interactive && 'transition-colors hover:border-primary/60 hover:bg-surface-2',
        className,
      )}
      {...rest}
    >
      {children}
    </Comp>
  );
}

/**
 * Section heading with the yellow accent bar ("Our Services", "Recent Transactions"),
 * an optional numbered badge ("① Enter Details") and a right-side action.
 */
export function SectionTitle({
  as: Comp = 'h2',
  number,
  accent = true,
  action,
  className,
  children,
}) {
  return (
    <div className={cn('mb-4 flex items-center justify-between gap-3', className)}>
      <Comp className="flex items-center gap-3 font-heading text-lg font-semibold md:text-xl">
        {number != null ? (
          <span className="grid h-8 w-8 place-items-center rounded-full bg-primary text-base font-bold text-black">
            {number}
          </span>
        ) : (
          accent && <span aria-hidden className="h-6 w-1.5 rounded-full bg-primary" />
        )}
        {children}
      </Comp>
      {action}
    </div>
  );
}

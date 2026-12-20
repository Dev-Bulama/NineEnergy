import { cn } from '../../lib/cn.js';

/**
 * Review & Confirm / Order Summary panel.
 *  rows:    [{ icon, label, value }]
 *  total:   { label, value }  (shown large in brand yellow)
 *  balance: { label, value, insufficient } (green, or red when insufficient)
 *  header:  optional node (provider logo / service block)
 *  children: CTA + notes
 */
export function OrderSummary({ header, rows = [], total, balance, className, children }) {
  return (
    <div className={cn('flex flex-col gap-5', className)}>
      {header && <div className="rounded-card border border-line bg-surface-2 p-5">{header}</div>}
      <dl className="flex flex-col gap-4">
        {rows.map(({ icon: Icon, label, value }) => (
          <div key={label} className="flex items-center justify-between gap-4">
            <dt className="flex items-center gap-3 text-[15px] text-white/90">
              {Icon && <Icon className="h-5 w-5 text-primary" aria-hidden />}
              {label}
            </dt>
            <dd className="text-right font-heading text-lg font-medium tabular-nums">{value}</dd>
          </div>
        ))}
        {total && (
          <div className="flex items-center justify-between gap-4 border-t border-line pt-5">
            <dt className="font-heading text-lg font-semibold">{total.label}</dt>
            <dd className="font-heading text-2xl font-bold tabular-nums text-primary md:text-3xl">
              {total.value}
            </dd>
          </div>
        )}
        {balance && (
          <div className="flex items-center justify-between gap-4 border-t border-line pt-4">
            <dt className="text-[15px] text-white/90">{balance.label}</dt>
            <dd
              className={cn(
                'font-heading text-lg font-semibold tabular-nums',
                balance.insufficient ? 'text-danger' : 'text-success',
              )}
            >
              {balance.value}
              {balance.insufficient && (
                <span className="block text-xs font-medium">Insufficient balance</span>
              )}
            </dd>
          </div>
        )}
      </dl>
      {children}
    </div>
  );
}

import { ArrowUp, ArrowDown } from 'lucide-react';
import { cn } from '../../lib/cn.js';
import { Card } from './Card.jsx';
import { Sparkline } from './Sparkline.jsx';

/**
 * KPI card: icon, label, big value, % change, optional sparkline.
 * `bare` renders without the card chrome (for the dashboard wallet strip dividers).
 */
export function StatCard({
  icon: Icon,
  label,
  value,
  delta,
  deltaUnit = '%',
  trend,
  sparkColor = 'primary',
  bare = false,
  hint,
  className,
}) {
  const up = delta != null && delta >= 0;
  const body = (
    <div className="flex flex-col gap-2">
      <div className="flex items-start gap-4">
        {Icon && <Icon className="h-10 w-10 shrink-0 text-primary" strokeWidth={2.2} aria-hidden />}
        <div className="min-w-0">
          <p className="text-sm text-white/85">{label}</p>
          <p className="mt-1 break-words font-heading text-2xl font-semibold leading-tight tabular-nums lg:text-[26px]">
            {value}
          </p>
          {hint && <p className="mt-1 text-sm text-muted">{hint}</p>}
        </div>
      </div>
      {(delta != null || trend) && (
        <div className={cn('flex items-end justify-between gap-3', Icon && 'pl-14')}>
          {delta != null ? (
            <p
              className={cn(
                'inline-flex items-center gap-1 text-sm font-semibold',
                up ? 'text-success' : 'text-danger',
              )}
            >
              {up ? (
                <ArrowUp className="h-4 w-4" aria-hidden />
              ) : (
                <ArrowDown className="h-4 w-4" aria-hidden />
              )}
              <span>
                <span className="sr-only">{up ? 'Up' : 'Down'} </span>
                {Math.abs(delta)}
                {deltaUnit}
              </span>
            </p>
          ) : (
            <span />
          )}
          {trend && (
            <Sparkline
              data={trend}
              color={sparkColor}
              width={110}
              height={36}
              className="shrink-0"
            />
          )}
        </div>
      )}
    </div>
  );
  if (bare) return <div className={className}>{body}</div>;
  return <Card className={cn('p-5', className)}>{body}</Card>;
}

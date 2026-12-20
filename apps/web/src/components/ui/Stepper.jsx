import { Fragment } from 'react';
import { Check } from 'lucide-react';
import { cn } from '../../lib/cn.js';

/**
 * Horizontal stepper (Enter Details → Confirm Payment → Get Token).
 * `current` is the 0-based active step; earlier steps show as complete.
 */
export function Stepper({ steps, current = 0, className }) {
  return (
    <ol className={cn('flex w-full items-start', className)} aria-label="Progress">
      {steps.map((label, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <Fragment key={label}>
            <li
              className="flex w-[4.5rem] shrink-0 flex-col items-center gap-2 text-center sm:w-40"
              aria-current={active ? 'step' : undefined}
            >
              <span
                className={cn(
                  'grid h-9 w-9 place-items-center rounded-full border-2 font-heading text-base font-semibold',
                  done && 'border-primary bg-primary text-black',
                  active && 'border-primary bg-primary text-black shadow-glow-sm',
                  !done && !active && 'border-white/80 text-white',
                )}
              >
                {done ? <Check className="h-5 w-5" strokeWidth={3} aria-hidden /> : i + 1}
              </span>
              <span
                className={cn(
                  'text-xs font-medium sm:whitespace-nowrap sm:text-base',
                  active || done ? 'text-primary' : 'text-white/90',
                )}
              >
                {label}
                {done && <span className="sr-only"> (completed)</span>}
              </span>
            </li>
            {i < steps.length - 1 && (
              <li aria-hidden className="relative mt-[17px] h-0.5 flex-1 bg-white/25">
                <span
                  className="absolute inset-y-0 left-0 bg-primary transition-all"
                  style={{ width: done ? '100%' : active ? '50%' : '0%' }}
                />
              </li>
            )}
          </Fragment>
        );
      })}
    </ol>
  );
}

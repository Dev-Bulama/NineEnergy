import { Star } from 'lucide-react';
import { cn } from '../../lib/cn.js';

/** Read-only star rating, announced as "4 out of 5 stars". */
export function Stars({ value, size = 'h-5 w-5', className }) {
  const rounded = Math.round(value);
  return (
    <span
      role="img"
      aria-label={`${value} out of 5 stars`}
      className={cn('inline-flex gap-0.5', className)}
    >
      {[1, 2, 3, 4, 5].map((i) => (
        <Star
          key={i}
          aria-hidden
          className={cn(size, i <= rounded ? 'fill-primary text-primary' : 'text-line-strong')}
        />
      ))}
    </span>
  );
}

/** Star picker: a radio group, so it works with keyboard and screen readers. */
export function StarPicker({ value, onChange, error }) {
  const labels = ['Very poor', 'Poor', 'Okay', 'Good', 'Excellent'];
  return (
    <fieldset>
      <legend className="mb-2 text-[15px] font-medium">
        Your rating <span className="text-danger">*</span>
      </legend>
      <div className="flex flex-wrap items-center gap-1">
        {[1, 2, 3, 4, 5].map((i) => (
          <label
            key={i}
            className="cursor-pointer rounded-full p-1 focus-within:ring-2 focus-within:ring-primary"
          >
            <input
              type="radio"
              name="rating"
              value={i}
              checked={value === i}
              onChange={() => onChange(i)}
              className="sr-only"
              aria-label={`${i} star${i > 1 ? 's' : ''}: ${labels[i - 1]}`}
            />
            <Star
              aria-hidden
              className={cn(
                'h-9 w-9 transition-colors',
                i <= value ? 'fill-primary text-primary' : 'text-line-strong hover:text-primary',
              )}
            />
          </label>
        ))}
        {value > 0 && <span className="ml-2 text-[15px] text-muted">{labels[value - 1]}</span>}
      </div>
      {error && (
        <p role="alert" className="mt-1 text-sm text-danger">
          {error}
        </p>
      )}
    </fieldset>
  );
}

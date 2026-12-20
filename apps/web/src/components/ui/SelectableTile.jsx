import { Check } from 'lucide-react';
import { cn } from '../../lib/cn.js';

/** Shared selected-state chrome: yellow border + corner check badge (network tiles, amount chips). */
export function SelectableTile({ selected, className, children, ...rest }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      className={cn(
        'relative rounded-chip border-2 bg-surface-2 transition-colors',
        selected ? 'border-primary bg-primary/[0.06]' : 'border-line hover:border-line-strong',
        className,
      )}
      {...rest}
    >
      {children}
      {selected && (
        <span className="absolute -right-2 -top-2 grid h-6 w-6 place-items-center rounded-full bg-primary text-black ring-4 ring-bg">
          <Check className="h-4 w-4" strokeWidth={3} aria-hidden />
        </span>
      )}
    </button>
  );
}

/** Keyboard support for a radio group of tiles (arrow keys move + select). */
export function onRadioGroupKeyDown(e) {
  const keys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'];
  if (!keys.includes(e.key)) return;
  const items = [...e.currentTarget.querySelectorAll('[role="radio"]:not([disabled])')];
  const i = items.indexOf(document.activeElement);
  if (i < 0) return;
  e.preventDefault();
  const next = items[(i + (keys.indexOf(e.key) < 2 ? 1 : -1) + items.length) % items.length];
  next.focus();
  next.click();
}

import { cn } from '../../lib/cn.js';

/** On/off switch (role=switch). */
export function Toggle({ checked, onChange, label, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-40',
        checked ? 'bg-primary' : 'bg-surface-3 ring-1 ring-inset ring-line',
      )}
    >
      <span
        aria-hidden
        className={cn(
          'absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all',
          checked ? 'left-[1.375rem] bg-black' : 'left-0.5',
        )}
      />
    </button>
  );
}

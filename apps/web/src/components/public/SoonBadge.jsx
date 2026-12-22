import { cn } from '../../lib/cn.js';

/** Small "Coming soon" pill for services that haven't launched (gas and oil delivery). */
export default function SoonBadge({ className }) {
  return (
    <span
      className={cn(
        'inline-block whitespace-nowrap rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-semibold uppercase leading-4 tracking-wide text-primary ring-1 ring-inset ring-primary/40',
        className,
      )}
    >
      Coming soon
    </span>
  );
}

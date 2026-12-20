import { Lightbulb } from 'lucide-react';
import { cn } from '../../lib/cn.js';

/** Yellow-tinted tip/notice box ("Tip: Enter your 10 or 11 digit meter number…"). */
export function Callout({ icon: Icon = Lightbulb, title, tone = 'primary', className, children }) {
  const tones = {
    primary: 'border-primary/40 bg-primary/[0.07] [&_svg]:text-primary',
    danger: 'border-danger/40 bg-danger/10 [&_svg]:text-danger',
    success: 'border-success/40 bg-success/10 [&_svg]:text-success',
  };
  return (
    <div
      className={cn(
        'flex items-start gap-3 rounded-input border p-4 text-[15px] text-white/90',
        tones[tone],
        className,
      )}
    >
      <Icon className="mt-0.5 h-6 w-6 shrink-0" aria-hidden />
      <p>
        {title && <strong className="font-semibold text-white">{title} </strong>}
        {children}
      </p>
    </div>
  );
}

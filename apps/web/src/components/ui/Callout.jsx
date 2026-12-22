import { Lightbulb, AlertCircle, CheckCircle2, AlertTriangle, Info } from 'lucide-react';
import { cn } from '../../lib/cn.js';

/** Yellow-tinted tip/notice box ("Tip: Enter your 10 or 11 digit meter number…"). */
const ICONS = {
  primary: Lightbulb,
  danger: AlertCircle,
  success: CheckCircle2,
  warning: AlertTriangle,
  info: Info,
};

export function Callout({ icon, title, tone = 'primary', className, children }) {
  const Icon = icon || ICONS[tone] || Lightbulb;
  const tones = {
    primary: 'border-primary/40 bg-primary/[0.07] [&_svg]:text-primary',
    danger: 'border-danger/40 bg-danger/10 [&_svg]:text-danger',
    success: 'border-success/40 bg-success/10 [&_svg]:text-success',
    warning: 'border-warning/40 bg-warning/10 [&_svg]:text-warning',
    info: 'border-info/40 bg-info/10 [&_svg]:text-info',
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
      <div role={tone === 'danger' || tone === 'warning' ? 'alert' : undefined}>
        {title && <strong className="font-semibold text-white">{title} </strong>}
        {children}
      </div>
    </div>
  );
}

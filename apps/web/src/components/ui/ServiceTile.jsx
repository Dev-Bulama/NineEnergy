import { ArrowRight } from 'lucide-react';
import { cn } from '../../lib/cn.js';

/**
 * Service entry point.
 *  - variant "grid": centred icon + 2-line title + "Buy Now →" (user dashboard / mobile home)
 *  - variant "row":  icon left, title + subtitle, round arrow right (landing service cards)
 * Renders as `as` (default 'a'); pass react-router `Link` with `to`.
 */
export function ServiceTile({
  as: Comp = 'a',
  icon: Icon,
  image,
  title,
  subtitle,
  cta = 'Buy Now',
  variant = 'grid',
  className,
  ...rest
}) {
  const visual = image ? (
    <img src={image} alt="" className="h-10 w-10 rounded-lg object-contain" loading="lazy" />
  ) : (
    Icon && <Icon className="h-10 w-10 text-primary" strokeWidth={2} aria-hidden />
  );

  if (variant === 'row') {
    return (
      <Comp
        className={cn(
          'group flex items-center gap-4 rounded-card border border-line bg-surface-1 bg-card-sheen p-4 shadow-card transition-colors hover:border-primary/60 md:p-5',
          className,
        )}
        {...rest}
      >
        <span className="shrink-0">{visual}</span>
        <span className="min-w-0 flex-1">
          <span className="block font-heading font-medium leading-snug text-white">{title}</span>
          {subtitle && <span className="mt-0.5 block text-xs text-muted">{subtitle}</span>}
        </span>
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-white/60 text-white transition-colors group-hover:border-primary group-hover:bg-primary group-hover:text-black">
          <ArrowRight className="h-4 w-4" aria-hidden />
        </span>
      </Comp>
    );
  }

  return (
    <Comp
      className={cn(
        'group flex flex-col items-center gap-3 rounded-card border border-line bg-surface-1 bg-card-sheen px-3 py-5 text-center shadow-card transition-colors hover:border-primary/60',
        className,
      )}
      {...rest}
    >
      {visual}
      <span className="font-heading text-[15px] font-medium leading-tight text-white">{title}</span>
      {cta && (
        <span className="mt-auto inline-flex items-center gap-1.5 rounded-full bg-surface-3 px-4 py-1.5 text-sm font-semibold text-primary transition-colors group-hover:bg-primary group-hover:text-black">
          {cta} <ArrowRight className="h-4 w-4" aria-hidden />
        </span>
      )}
    </Comp>
  );
}

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronDown, Ellipsis } from 'lucide-react';
import { iconFor } from '../Icon.jsx';
import { cn } from '../../lib/cn.js';
import { useComingSoon } from '../../lib/comingSoon.js';
import SoonBadge from '../public/SoonBadge.jsx';

/**
 * Service cards under the hero (row cards; 2-column grid on phones). Live services show;
 * coming-soon ones (gas, oil) wait behind a "More" card.
 */
export default function ServiceCards({ items = [], heroStyle = 'A' }) {
  const soon = useComingSoon();
  const [more, setMore] = useState(false);
  const live = items.filter((s) => !soon(s.slug));
  const later = items.filter((s) => soon(s.slug));
  const shown = more ? [...live, ...later] : live;
  return (
    <section
      aria-label="Services"
      className="relative mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-12 xl:px-20"
    >
      <ul className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-5 xl:gap-4">
        {shown.map((s) => {
          const Icon = iconFor(s.icon);
          const href = s.href || `/services/${s.slug}`;
          return (
            <li key={s.title}>
              <Link
                to={href}
                className={cn(
                  'group flex h-full items-center gap-2 rounded-card border bg-surface-1/90 p-3 sm:gap-3 sm:p-4 shadow-card backdrop-blur transition-all hover:-translate-y-0.5 xl:gap-2.5 xl:px-4 xl:py-6',
                  heroStyle === 'A'
                    ? 'border-flame/40 shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_8px_30px_rgba(227,23,10,0.15)] hover:border-primary'
                    : 'border-line hover:border-primary/70',
                )}
              >
                <Icon
                  className="h-9 w-9 shrink-0 text-primary xl:h-10 xl:w-10"
                  strokeWidth={2}
                  aria-hidden
                />
                <span className="min-w-0 flex-1">
                  <span className="block font-heading text-sm font-medium leading-snug sm:text-base">
                    {s.title}
                  </span>
                  {soon(s.slug) ? (
                    <SoonBadge className="mt-1" />
                  ) : (
                    s.subtitle && (
                      <span className="mt-0.5 hidden text-xs text-muted sm:block xl:hidden 2xl:block">
                        {s.subtitle}
                      </span>
                    )
                  )}
                </span>
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary sm:h-7 sm:w-7 text-black transition-transform group-hover:translate-x-0.5">
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </span>
              </Link>
            </li>
          );
        })}
        {later.length > 0 && (
          <li>
            <button
              type="button"
              aria-expanded={more}
              onClick={() => setMore((v) => !v)}
              className="group flex h-full w-full items-center gap-2 rounded-card border border-line bg-surface-1/90 p-3 text-left shadow-card backdrop-blur transition-all hover:-translate-y-0.5 hover:border-primary sm:gap-3 sm:p-4 xl:gap-2.5 xl:px-4 xl:py-6"
            >
              <Ellipsis className="h-9 w-9 shrink-0 text-primary xl:h-10 xl:w-10" aria-hidden />
              <span className="min-w-0 flex-1 font-heading text-sm font-medium sm:text-base">
                {more ? 'Show less' : 'More'}
              </span>
              <ChevronDown
                className={cn('h-5 w-5 shrink-0 transition-transform', more && 'rotate-180')}
                aria-hidden
              />
            </button>
          </li>
        )}
      </ul>
    </section>
  );
}

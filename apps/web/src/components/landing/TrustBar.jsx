import { Users } from 'lucide-react';
import { iconFor } from '../Icon.jsx';

/** Trust items + "Trusted by Millions" ribbon (01). */
export default function TrustBar({ content }) {
  if (!content) return null;
  return (
    <section
      aria-label="Why customers trust us"
      className="mt-10 border-y border-white/5 bg-surface-1/50"
    >
      <div className="mx-auto flex max-w-[1440px] flex-col lg:flex-row lg:items-stretch">
        <ul className="grid flex-1 grid-cols-3 divide-x divide-white/10 px-2 py-6 sm:px-6 lg:grid-cols-4 lg:px-12 xl:pl-20">
          {content.items.map((t, i) => {
            const Icon = iconFor(t.icon);
            return (
              <li key={t.title} className={i === 3 ? 'hidden lg:flex' : 'flex'}>
                <div className="mx-auto flex flex-col items-center gap-2 px-2 text-center sm:flex-row sm:text-left lg:gap-4">
                  <Icon
                    className={`h-9 w-9 shrink-0 text-primary lg:h-11 lg:w-11 ${t.icon === 'headphones' ? '' : 'fill-primary/90'}`}
                    aria-hidden
                  />
                  <p className="text-sm leading-snug text-white/90 sm:text-base">
                    {t.title}
                    <span className="block">{t.subtitle}</span>
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
        {content.ribbon && (
          <div className="relative flex items-center gap-4 overflow-hidden px-6 py-5 lg:w-[460px] lg:pl-24">
            <div
              aria-hidden
              className="absolute inset-0 bg-primary lg:[clip-path:polygon(14%_0,100%_0,100%_100%,0_100%)]"
            />
            <div
              aria-hidden
              className="absolute inset-y-0 left-0 hidden w-28 bg-flame lg:block lg:[clip-path:polygon(50%_0,62%_0,12%_100%,0_100%)]"
            />
            <Users className="relative h-10 w-10 shrink-0 fill-black text-black" aria-hidden />
            <p className="relative font-heading text-black">
              <span className="block text-lg font-bold">{content.ribbon.title}</span>
              <span className="block">{content.ribbon.subtitle}</span>
            </p>
          </div>
        )}
      </div>
    </section>
  );
}

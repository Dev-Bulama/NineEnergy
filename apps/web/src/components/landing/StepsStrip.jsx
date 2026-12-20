import { Link } from 'react-router-dom';
import { ArrowRight, ChevronRight } from 'lucide-react';
import { iconFor } from '../Icon.jsx';

/** "Simple. Fast. Reliable." 3-step strip (01) — compact CTA card on phones (03). */
export default function StepsStrip({ content }) {
  if (!content) return null;
  return (
    <section
      id="how-it-works"
      aria-labelledby="steps-title"
      className="mx-auto mt-10 max-w-[1440px] scroll-mt-24 px-4 sm:px-6 lg:px-12 xl:px-20"
    >
      <div className="relative overflow-hidden rounded-card border border-primary/50 bg-surface-1 bg-card-sheen p-5 shadow-card md:border-line md:p-8 lg:p-10">
        <div
          aria-hidden
          className="absolute -bottom-20 right-0 hidden h-60 w-[40rem] rotate-[-8deg] rounded-full bg-primary/15 blur-3xl md:block"
        />
        <div className="relative flex flex-col gap-8 lg:flex-row lg:items-center">
          <div className="flex items-center justify-between gap-4 lg:block lg:w-[34%] xl:w-[32%]">
            <div>
              <h2
                id="steps-title"
                className="font-heading text-xl font-bold sm:text-3xl lg:text-[34px] lg:leading-tight 2xl:text-[40px]"
              >
                {content.title}
              </h2>
              <p className="mt-1 text-sm text-white/85 sm:text-lg">{content.subtitle}</p>
            </div>
            {content.cta && (
              <Link
                to={content.cta.href}
                className="inline-flex h-12 shrink-0 items-center gap-1.5 rounded-full bg-primary px-6 font-heading font-semibold text-black shadow-glow hover:bg-primary-hover lg:mt-6 lg:h-14 lg:px-8 lg:text-lg"
              >
                <span className="lg:hidden">Start Now</span>
                <span className="hidden lg:inline">{content.cta.label}</span>
                <ChevronRight className="h-5 w-5" aria-hidden />
              </Link>
            )}
          </div>

          <ol className="hidden flex-1 items-start justify-center gap-2 md:flex">
            {content.steps.map((s, i) => {
              const Icon = iconFor(s.icon);
              return (
                <li key={s.title} className="flex items-start gap-2">
                  <div className="flex w-44 flex-col items-center gap-3 text-center">
                    <span className="grid h-7 w-7 place-items-center rounded-full bg-flame-deep text-sm font-bold">
                      {i + 1}
                    </span>
                    <Icon className="h-11 w-11 text-white" aria-hidden />
                    <p className="text-[15px] font-medium leading-snug">
                      {s.title}
                      <span className="block">{s.subtitle}</span>
                    </p>
                  </div>
                  {i < content.steps.length - 1 && (
                    <ArrowRight className="mt-16 h-6 w-6 text-primary" aria-hidden />
                  )}
                </li>
              );
            })}
          </ol>

          {content.image?.src && (
            <picture className="hidden xl:block">
              <source srcSet={content.image.src} type="image/webp" />
              <img
                src={content.image.fallback || content.image.src}
                alt={content.image.alt || ''}
                loading="lazy"
                width="340"
                height="220"
                className="w-[280px] [mask-image:radial-gradient(ellipse_at_center,black_55%,transparent_78%)] 2xl:w-[340px]"
              />
            </picture>
          )}
        </div>
      </div>
    </section>
  );
}

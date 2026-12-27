import { Link } from 'react-router-dom';
import { Zap, ChevronRight, Gift, Play } from 'lucide-react';
import { cn } from '../../lib/cn.js';

/** Landing hero. `content.style` 'A' (01, woman + phone) or 'B' (02, house + utilities). */
export default function Hero({ content }) {
  const style = content.style === 'B' ? 'B' : 'A';
  const img = content.images?.[style];
  const highlight =
    typeof content.titleHighlight === 'object'
      ? content.titleHighlight[style]
      : content.titleHighlight;

  return (
    <section
      aria-labelledby="hero-title"
      data-theme="dark"
      className="relative isolate overflow-hidden bg-bg"
    >
      {/* backdrop glows */}
      <div aria-hidden className="absolute inset-0 -z-10">
        <div
          className={cn(
            'absolute -top-24 right-0 h-[560px] w-[70%] rounded-full blur-3xl',
            style === 'A' ? 'bg-flame/25' : 'bg-primary/10',
          )}
        />
        {style === 'A' && (
          <>
            <div className="absolute -left-40 bottom-0 h-72 w-[42rem] -rotate-12 rounded-full bg-flame/30 blur-3xl" />
            <div className="absolute bottom-10 right-0 h-48 w-[36rem] rotate-12 rounded-full bg-flame/30 blur-3xl" />
          </>
        )}
        {/* fade the hero art into the page so it never ends on a hard edge */}
        <div className="absolute inset-x-0 bottom-0 z-0 h-40 bg-gradient-to-t from-bg via-bg/70 to-transparent" />
      </div>

      <div className="relative mx-auto max-w-[1440px] px-4 pb-14 pt-8 sm:px-6 lg:px-12 lg:pb-24 lg:pt-12 xl:px-20">
        {img && (
          <picture>
            <source srcSet={img.src} type="image/webp" />
            <img
              src={img.fallback || img.src}
              alt={img.alt || ''}
              {...{ fetchpriority: 'high' }}
              width={style === 'A' ? 580 : 892}
              height={style === 'A' ? 405 : 400}
              className={cn(
                'pointer-events-none absolute right-0 -z-20 object-cover',
                // phones: image sits in its own lane below the headline (03); tablet: right half; desktop: right 52%
                'top-[190px] h-[330px] w-[50%] sm:top-0 sm:h-full sm:w-[48%] lg:w-[52%]',
                style === 'A' ? 'object-[40%_20%]' : 'object-[60%_50%]',
                '[mask-image:linear-gradient(to_right,transparent_0%,black_30%,black_85%,transparent_100%),linear-gradient(to_bottom,black_70%,transparent_100%)] [mask-composite:intersect]',
              )}
            />
          </picture>
        )}

        <div className="max-w-[46rem]">
          <p
            className={cn(
              'inline-flex items-center gap-2 rounded-full border bg-black/50 px-4 py-1.5 text-sm font-medium backdrop-blur sm:text-base',
              style === 'A' ? 'border-flame/50' : 'border-white/20',
            )}
          >
            <Zap className="h-4 w-4 fill-primary text-primary" aria-hidden />
            {content.badges?.join(' • ')}
          </p>
          <h1
            id="hero-title"
            className="mt-5 font-heading text-[40px] font-extrabold leading-[1.05] tracking-tight sm:text-6xl lg:text-[72px]"
          >
            <span className="block">{content.titleTop}</span>
            <span className="block text-primary">{highlight}</span>
          </h1>
          <p className="mt-5 max-w-[56%] text-base text-white/90 sm:max-w-[50%] sm:text-xl lg:max-w-[34rem]">
            {content.subtitle}
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-6">
            {content.primaryCta && (
              <Link
                to={content.primaryCta.href}
                className="inline-flex h-14 items-center gap-2 rounded-full bg-primary px-8 font-heading text-lg font-semibold text-black shadow-glow transition-colors hover:bg-primary-hover"
              >
                <Zap className="h-5 w-5 fill-black" aria-hidden />
                {content.primaryCta.label}
                <ChevronRight className="h-5 w-5" aria-hidden />
              </Link>
            )}
            <Link
              to="/gift-shop"
              className="inline-flex h-14 items-center gap-2 rounded-full border-2 border-primary bg-black/50 px-7 font-heading text-lg font-semibold text-white backdrop-blur transition-colors hover:bg-primary hover:text-black"
            >
              <Gift className="h-5 w-5" aria-hidden />
              Gift shop
            </Link>
            {content.secondaryCta && (
              <a
                href={content.secondaryCta.href}
                className="group hidden items-center gap-3 font-heading font-medium sm:inline-flex"
              >
                <span className="grid h-12 w-12 place-items-center rounded-full border-2 border-white transition-colors group-hover:border-primary group-hover:text-primary">
                  <Play className="h-5 w-5 fill-current" aria-hidden />
                </span>
                {content.secondaryCta.label}
              </a>
            )}
          </div>
        </div>

        {content.slogan && style === 'A' && (
          <p className="absolute right-6 top-24 hidden -rotate-6 text-right font-script text-5xl leading-tight text-white xl:right-16 xl:block 2xl:text-6xl">
            {content.slogan.split('. ').map((part, i, arr) => (
              <span key={part} className={cn('block', i === arr.length - 1 && 'text-primary')}>
                {part}
                {i < arr.length - 1 ? '.' : ''}
              </span>
            ))}
            <span
              aria-hidden
              className="ml-auto mt-1 block h-1 w-40 -rotate-3 rounded-full bg-primary"
            />
          </p>
        )}
      </div>
    </section>
  );
}

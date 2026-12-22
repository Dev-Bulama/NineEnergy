import { createContext, useContext, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  BadgeCheck,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Info,
  Megaphone,
  Pause,
  Play,
  TriangleAlert,
  X,
} from 'lucide-react';
import { cn } from '../../lib/cn.js';
import { Button, Modal } from '../ui/index.js';
import {
  remember,
  remembered,
  track as send,
  useImpression,
  usePlacements,
} from '../../lib/content.js';
import { useAuth } from '../../lib/auth.jsx';

/**
 * Banners render in two ways: from the live feed (the wrappers at the bottom of each section)
 * and in Admin › Content's preview, where nothing is tracked and links don't navigate.
 */
export const PreviewMode = createContext(false);
function useTrack() {
  const preview = useContext(PreviewMode);
  return preview ? () => {} : send;
}
function useSeen(banner) {
  const preview = useContext(PreviewMode);
  return useImpression(preview ? null : banner);
}

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/* ------------------------------------------------------------------------------------------ */
/* Pieces                                                                                      */
/* ------------------------------------------------------------------------------------------ */

/** Banner image at the right width for the screen: WebP with a JPEG fallback. */
export function BannerImage({
  image,
  className,
  sizes = '(max-width: 900px) 100vw, 1200px',
  eager,
}) {
  if (!image) return null;
  return (
    <picture>
      <source type="image/webp" srcSet={`${image.mobile} 900w, ${image.web} 1600w`} sizes={sizes} />
      <img
        src={image.fallback}
        srcSet={`${image.mobileFallback} 900w, ${image.fallback} 1600w`}
        sizes={sizes}
        alt={image.alt || ''}
        width={image.width}
        height={image.height}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        className={className}
      />
    </picture>
  );
}

/** The call to action: app routes and services open in place, other sites in a new tab. */
export function Cta({
  banner,
  className,
  onFollow,
  variant = 'primary',
  size = 'md',
  plain,
  children,
}) {
  const track = useTrack();
  const preview = useContext(PreviewMode);
  const { cta } = banner;
  if (!cta) return null;
  const follow = (e) => {
    if (preview) return e.preventDefault();
    track(banner.id, 'click');
    onFollow?.();
  };
  const external = cta.kind === 'external';
  const props = external
    ? { as: 'a', href: cta.href, target: '_blank', rel: 'noopener noreferrer' }
    : { as: Link, to: cta.href };
  const label = (
    <>
      {cta.text}
      {external ? (
        <>
          <ExternalLink className="h-4 w-4" aria-hidden />
          <span className="sr-only"> (opens in a new tab)</span>
        </>
      ) : (
        <ArrowRight className="h-4 w-4" aria-hidden />
      )}
    </>
  );
  if (plain) {
    const { as: Tag, ...rest } = props;
    return (
      <Tag
        {...rest}
        onClick={follow}
        className={cn('inline-flex items-center gap-1.5 font-semibold underline', className)}
      >
        {children ?? label}
      </Tag>
    );
  }
  return (
    <Button {...props} onClick={follow} variant={variant} size={size} className={className}>
      {label}
    </Button>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Pop-up flyer                                                                                */
/* ------------------------------------------------------------------------------------------ */

/** The flyer itself. `onClose(type)` gets 'dismiss', 'never' or nothing (CTA followed). */
export function PopupView({ banner: b, onClose }) {
  return (
    <Modal
      open
      onClose={() => onClose('dismiss')}
      dismissible={b.dismissible}
      title={b.title || 'Offer'}
      hideTitle={!b.title || !!b.image}
      size="md"
      className={cn(
        'p-0 sm:p-0',
        // Keep the close button readable over the image.
        b.image &&
          '[&>button[aria-label="Close dialog"]]:bg-black/70 [&>button[aria-label="Close dialog"]]:text-snow',
      )}
    >
      {b.image && (
        <BannerImage
          image={b.image}
          eager
          sizes="(max-width: 640px) 100vw, 512px"
          className="block max-h-[56vh] w-full rounded-t-3xl object-cover sm:rounded-t-card"
        />
      )}
      <div className="space-y-3 p-6 pt-5">
        {b.title && b.image && (
          <p aria-hidden className="font-heading text-xl font-bold">
            {b.title}
          </p>
        )}
        {b.body && <p className="text-[15px] leading-relaxed text-white/85">{b.body}</p>}
        <div className="flex flex-col gap-2 pt-2 sm:flex-row sm:items-center">
          <Cta banner={b} onFollow={() => onClose()} className="sm:flex-1" />
          <Button variant="ghost" onClick={() => onClose('dismiss')}>
            {b.cta ? 'Not now' : 'Close'}
          </Button>
        </div>
        {b.allowNeverAgain && (
          <button
            type="button"
            onClick={() => onClose('never')}
            className="block w-full pt-1 text-center text-sm text-muted underline hover:text-white"
          >
            Don’t show this again
          </button>
        )}
      </div>
    </Modal>
  );
}

const SEEN = 'nine.popups';

/**
 * Dashboard pop-up: the highest-priority eligible flyer, one per dashboard visit. The server
 * applies audience, schedule and frequency caps; everything but "every time" is also kept in
 * this tab, so a cached feed can't show the same flyer twice.
 */
export function PopupFlyer() {
  const qc = useQueryClient();
  const { data } = usePlacements();
  const [b, setB] = useState(undefined); // undefined: not chosen yet; null: nothing to show

  useEffect(() => {
    if (b !== undefined || !data) return;
    const seen = new Set(remembered('session', SEEN));
    const next =
      (data.popups || []).find((p) => p.frequency?.kind === 'always' || !seen.has(p.id)) || null;
    setB(next);
    if (next) {
      send(next.id, 'impression');
      remember('session', SEEN, next.id);
    }
  }, [data, b]);

  if (!b) return null;
  const close = (type) => {
    if (type) send(b.id, type);
    setB(null);
    // Let the server's caps apply on the next feed.
    setTimeout(() => qc.invalidateQueries({ queryKey: ['placements'] }), 2000);
  };
  return <PopupView banner={b} onClose={close} />;
}

/* ------------------------------------------------------------------------------------------ */
/* Hero slider                                                                                 */
/* ------------------------------------------------------------------------------------------ */

function Slide({ banner, active, eager }) {
  const ref = useSeen(active ? banner : null);
  return (
    <div
      ref={ref}
      role="group"
      aria-roledescription="slide"
      aria-label={banner.title || banner.image?.alt || 'Promotion'}
      hidden={!active}
      className="relative h-full"
    >
      <BannerImage
        image={banner.image}
        eager={eager}
        className="absolute inset-0 h-full w-full object-cover"
      />
      {(banner.title || banner.body || banner.cta) && (
        <div className="relative z-10 flex h-full max-w-[34rem] flex-col justify-end gap-3 bg-gradient-to-r from-black/85 via-black/55 to-transparent p-6 pb-16 sm:p-8 sm:pb-16 md:justify-center">
          {banner.title && (
            <h2 className="font-heading text-2xl font-extrabold leading-tight sm:text-3xl md:text-[36px]">
              {banner.title}
            </h2>
          )}
          {banner.body && <p className="text-[15px] text-white/90 sm:text-base">{banner.body}</p>}
          <Cta banner={banner} className="self-start" />
        </div>
      )}
    </div>
  );
}

const ctl = 'grid h-9 w-9 place-items-center rounded-full hover:bg-white/10';

/**
 * Slides. Auto-advance every 7 seconds unless the viewer prefers reduced motion, hovers,
 * focuses it or presses pause. The parent sets the height (aspect or min-height).
 */
export function HeroSlides({ slides, className, label = 'Promotions' }) {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hold, setHold] = useState(false);
  const n = slides.length;
  const at = n ? i % n : 0;
  const auto = n > 1 && !paused && !hold && !prefersReducedMotion();
  useEffect(() => {
    if (!auto) return undefined;
    const t = setTimeout(() => setI((x) => (x + 1) % n), 7000);
    return () => clearTimeout(t);
  }, [auto, at, n]);
  if (!n) return null;
  const go = (d) => setI((x) => (x + d + n) % n);
  return (
    <section
      data-theme="dark"
      aria-roledescription="carousel"
      aria-label={label}
      className={cn(
        'relative overflow-hidden rounded-card border border-line bg-surface-1',
        className,
      )}
      onMouseEnter={() => setHold(true)}
      onMouseLeave={() => setHold(false)}
      onFocus={() => setHold(true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setHold(false)}
    >
      <div aria-live={auto ? 'off' : 'polite'} className="absolute inset-0">
        {slides.map((b, k) => (
          <Slide key={b.id} banner={b} active={k === at} eager={k === 0} />
        ))}
      </div>
      {n > 1 && (
        <div className="absolute bottom-3 right-3 z-20 flex items-center gap-1 rounded-full bg-black/70 p-1 backdrop-blur">
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            className={ctl}
            aria-label={paused ? 'Play slides' : 'Pause slides'}
          >
            {paused ? (
              <Play className="h-4 w-4" aria-hidden />
            ) : (
              <Pause className="h-4 w-4" aria-hidden />
            )}
          </button>
          <button type="button" onClick={() => go(-1)} className={ctl} aria-label="Previous slide">
            <ChevronLeft className="h-5 w-5" aria-hidden />
          </button>
          <span className="px-1 text-xs tabular-nums text-white">
            {at + 1} / {n}
          </span>
          <button type="button" onClick={() => go(1)} className={ctl} aria-label="Next slide">
            <ChevronRight className="h-5 w-5" aria-hidden />
          </button>
        </div>
      )}
    </section>
  );
}

/** Live slides for a placement (landing, dashboard), or `fallback` when none are live. */
export function HeroSlider({ placement, fallback = null, ...rest }) {
  const { data } = usePlacements();
  const slides = data?.hero?.[placement] || [];
  if (!slides.length) return fallback;
  return <HeroSlides slides={slides} {...rest} />;
}

/* ------------------------------------------------------------------------------------------ */
/* Inline slot                                                                                 */
/* ------------------------------------------------------------------------------------------ */

export function InlineCard({ banner }) {
  const ref = useSeen(banner);
  if (banner.image && !banner.title && !banner.body) {
    const img = <BannerImage image={banner.image} className="block h-auto w-full object-cover" />;
    return (
      <div ref={ref} className="overflow-hidden rounded-card border border-line">
        {banner.cta ? (
          <Cta banner={banner} plain className="block">
            {img}
            <span className="sr-only">{banner.cta.text}</span>
          </Cta>
        ) : (
          img
        )}
      </div>
    );
  }
  return (
    <div
      ref={ref}
      className="flex flex-col overflow-hidden rounded-card border border-primary/30 bg-surface-1 sm:flex-row"
    >
      {banner.image && (
        <BannerImage
          image={banner.image}
          sizes="(max-width: 640px) 100vw, 320px"
          className="block aspect-[2/1] w-full object-cover sm:aspect-auto sm:h-full sm:w-64 sm:shrink-0"
        />
      )}
      <div className="flex flex-1 flex-col gap-2 p-5">
        <p className="text-xs font-semibold uppercase tracking-wide text-primary">Sponsored</p>
        {banner.title && <p className="font-heading text-lg font-semibold">{banner.title}</p>}
        {banner.body && <p className="text-[15px] text-white/85">{banner.body}</p>}
        <Cta banner={banner} size="sm" className="mt-1 self-start" />
      </div>
    </div>
  );
}

/** A named ad slot. Shows the top banner for it, or nothing. */
export function InlineSlot({ slot, className }) {
  const { data } = usePlacements();
  const banner = data?.inline?.[slot]?.[0];
  if (!banner) return null;
  return (
    <aside aria-label="Promotion" className={className} data-slot={slot}>
      <InlineCard banner={banner} />
    </aside>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Marquee                                                                                     */
/* ------------------------------------------------------------------------------------------ */

export const MARQUEE_SPEED = { slow: 60, normal: 40, fast: 24 }; // seconds per loop
export const MARQUEE_DEFAULT = { background: '#1A1405', color: '#FFFFFF' };

/**
 * Scrolling ticker. Pauses on hover and focus, has a pause button, and stays still for viewers
 * who prefer reduced motion. Colours and speed come from the first item.
 */
export function MarqueeView({ items, className }) {
  const [paused, setPaused] = useState(false);
  const ref = useSeen(items[0]);
  if (!items.length) return null;
  const style = items[0].style || {};
  const reduced = prefersReducedMotion();
  const duration =
    (MARQUEE_SPEED[style.speed] || MARQUEE_SPEED.normal) * Math.max(1, items.length / 2);
  const item = (b, live) => (
    <>
      <Megaphone className="h-4 w-4 shrink-0" aria-hidden />
      {b.body}
      {b.cta &&
        (live ? (
          <Cta banner={b} plain />
        ) : (
          <span className="font-semibold underline">{b.cta.text}</span>
        ))}
    </>
  );
  return (
    <section
      ref={ref}
      aria-label="News"
      className={cn(
        'group relative flex items-center overflow-hidden rounded-input border border-line',
        className,
      )}
      style={{
        background: style.background || MARQUEE_DEFAULT.background,
        color: style.color || MARQUEE_DEFAULT.color,
      }}
    >
      {reduced ? (
        <ul className="flex flex-1 flex-wrap gap-y-1 py-2">
          {items.map((b) => (
            <li key={b.id} className="inline-flex items-center gap-2 px-4">
              {item(b, true)}
            </li>
          ))}
        </ul>
      ) : (
        <>
          <ul className="sr-only">
            {items.map((b) => (
              <li key={b.id}>
                {b.body} {b.cta && <Cta banner={b} plain />}
              </li>
            ))}
          </ul>
          <div aria-hidden className="flex-1 overflow-hidden py-2.5">
            <div
              className="flex w-max animate-marquee group-focus-within:[animation-play-state:paused] group-hover:[animation-play-state:paused]"
              style={{
                animationDuration: `${duration}s`,
                animationPlayState: paused ? 'paused' : undefined,
              }}
            >
              {[0, 1].map((copy) => (
                <span key={copy} className="flex">
                  {items.map((b) => (
                    <span
                      key={b.id}
                      className="inline-flex items-center gap-2 whitespace-nowrap px-6"
                    >
                      {item(b, false)}
                    </span>
                  ))}
                </span>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            className="mr-1 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-black/50 text-snow hover:bg-black/70"
            aria-label={paused ? 'Play news ticker' : 'Pause news ticker'}
          >
            {paused ? (
              <Play className="h-4 w-4" aria-hidden />
            ) : (
              <Pause className="h-4 w-4" aria-hidden />
            )}
          </button>
        </>
      )}
    </section>
  );
}

export function Marquee({ className }) {
  const { data } = usePlacements();
  const items = data?.marquee || [];
  if (!items.length) return null;
  return <MarqueeView items={items} className={className} />;
}

/* ------------------------------------------------------------------------------------------ */
/* Announcement bar                                                                            */
/* ------------------------------------------------------------------------------------------ */

const TONES = {
  info: { icon: Info, cls: 'bg-[#0d1b2e] border-info/50', iconCls: 'text-info' },
  warning: { icon: TriangleAlert, cls: 'bg-[#2a1f05] border-warning/50', iconCls: 'text-warning' },
  success: { icon: BadgeCheck, cls: 'bg-[#0b2418] border-success/50', iconCls: 'text-success' },
};

export function AnnouncementView({ banner, onDismiss }) {
  const ref = useSeen(banner);
  const tone = TONES[banner.style?.tone] || TONES.info;
  const Icon = tone.icon;
  return (
    <div ref={ref} role="region" aria-label="Announcement" className={cn('border-b', tone.cls)}>
      <div className="mx-auto flex max-w-[1440px] items-start gap-3 px-4 py-2.5 text-[15px] sm:items-center sm:px-6 lg:px-8">
        <Icon className={cn('mt-0.5 h-5 w-5 shrink-0 sm:mt-0', tone.iconCls)} aria-hidden />
        <p className="flex-1">
          {banner.title && <strong className="font-semibold">{banner.title} </strong>}
          {banner.body}
          {banner.cta && (
            <>
              {' '}
              <Cta banner={banner} plain />
            </>
          )}
        </p>
        {banner.dismissible && (
          <button
            type="button"
            onClick={onDismiss}
            className="-my-1 grid h-9 w-9 shrink-0 place-items-center rounded-full hover:bg-white/10"
            aria-label="Dismiss announcement"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
}

const DISMISSED = 'nine.announcements';

/** Top-of-page notice. Dismissals are kept on the account, or in this browser for visitors. */
export function AnnouncementBar() {
  const { user } = useAuth();
  const { data } = usePlacements();
  const [hidden, setHidden] = useState(() => new Set(remembered('local', DISMISSED)));
  const banner = (data?.announcements || []).find((b) => !hidden.has(b.id));
  if (!banner) return null;
  const dismiss = () => {
    send(banner.id, 'dismiss');
    if (!user) remember('local', DISMISSED, banner.id);
    setHidden((s) => new Set([...s, banner.id]));
  };
  return <AnnouncementView banner={banner} onDismiss={dismiss} />;
}

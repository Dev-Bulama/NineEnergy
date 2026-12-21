import { useEffect, useLayoutEffect, useState } from 'react';
import {
  AnnouncementView,
  HeroSlides,
  InlineCard,
  MarqueeView,
  PopupView,
  PreviewMode,
} from '../../../components/content/Banners.jsx';

/**
 * Bare page that Admin › Content loads in an iframe (desktop or phone width) to show a banner
 * as customers will see it. The editor posts the banner here; only messages from this site's
 * own parent window are read. Nothing is tracked and links don't navigate.
 */
export const PREVIEW_MESSAGE = 'nine:banner-preview';

const Block = ({ className }) => (
  <div aria-hidden className={`rounded-card border border-line bg-surface-1 ${className}`} />
);

function MockPage({ children, top }) {
  return (
    <div className="min-h-dvh bg-bg">
      {top}
      <div className="mx-auto max-w-[1240px] space-y-5 p-4 sm:p-6">
        <div aria-hidden className="h-8 w-56 rounded-full bg-surface-2" />
        {children}
        <div className="grid gap-4 sm:grid-cols-3">
          <Block className="h-28" />
          <Block className="h-28" />
          <Block className="hidden h-28 sm:block" />
        </div>
        <Block className="h-48" />
      </div>
    </div>
  );
}

function Render({ banner: b }) {
  switch (b.type) {
    case 'popup':
      return (
        <MockPage>
          <PopupView banner={b} onClose={() => {}} />
        </MockPage>
      );
    case 'hero':
      return (
        <MockPage>
          <HeroSlides
            slides={[b]}
            className={
              b.placement === 'landing'
                ? 'aspect-[4/5] sm:aspect-[2/1] lg:aspect-[16/6]'
                : 'min-h-[260px] lg:w-[42%]'
            }
          />
        </MockPage>
      );
    case 'inline':
      return (
        <MockPage>
          <InlineCard banner={b} />
        </MockPage>
      );
    case 'marquee':
      return (
        <MockPage>
          <MarqueeView items={[b]} />
        </MockPage>
      );
    case 'announcement':
      return (
        <MockPage top={<AnnouncementView banner={b} onDismiss={() => {}} />}>
          <Block className="h-24" />
        </MockPage>
      );
    default:
      return null;
  }
}

export default function BannerPreview() {
  const [banner, setBanner] = useState(null);
  // Look, don't touch: nothing here takes focus (a pop-up would otherwise pull the editor's
  // keyboard focus into the frame mid-typing) or responds to clicks. Layout effects run before
  // the dialog's focus effect.
  useLayoutEffect(() => {
    document.body.inert = true;
    return () => {
      document.body.inert = false;
    };
  }, []);
  useEffect(() => {
    const onMessage = (e) => {
      if (e.origin !== window.location.origin || e.source !== window.parent) return;
      if (e.data?.type === PREVIEW_MESSAGE) setBanner(e.data.banner || null);
    };
    window.addEventListener('message', onMessage);
    window.parent?.postMessage({ type: `${PREVIEW_MESSAGE}:ready` }, window.location.origin);
    return () => window.removeEventListener('message', onMessage);
  }, []);
  useEffect(() => {
    document.title = 'Banner preview';
  }, []);
  return (
    <PreviewMode.Provider value>
      <main>
        {banner ? (
          <Render banner={banner} />
        ) : (
          <p className="p-6 text-muted">Fill in the form to see a preview.</p>
        )}
      </main>
    </PreviewMode.Provider>
  );
}

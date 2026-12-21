import { Badge } from '../../../components/ui/index.js';

export const TYPE_LABELS = {
  popup: 'Pop-up flyer',
  hero: 'Hero slide',
  inline: 'Inline ad',
  marquee: 'Marquee',
  announcement: 'Announcement',
};

export const STATE_TONES = {
  live: ['success', 'Live'],
  scheduled: ['info', 'Scheduled'],
  draft: ['neutral', 'Draft'],
  expired: ['warning', 'Expired'],
  archived: ['neutral', 'Archived'],
};

export function StateBadge({ state }) {
  const [tone, label] = STATE_TONES[state] || ['neutral', state];
  return <Badge tone={tone}>{label}</Badge>;
}

export const AUDIENCE_OPTIONS = [
  { value: 'all', label: 'Everyone' },
  { value: 'new', label: 'New customers' },
  { value: 'tier', label: 'KYC tiers' },
  { value: 'zero_txn', label: 'Customers with no purchases yet' },
  { value: 'inactive', label: 'Inactive customers' },
  { value: 'users', label: 'Specific customers' },
];

export const FREQUENCY_OPTIONS = [
  { value: 'always', label: 'Every time' },
  { value: 'session', label: 'Once per visit' },
  { value: 'daily', label: 'Once a day (Lagos time)' },
  { value: 'hours', label: 'Once every N hours' },
  { value: 'once', label: 'Once ever' },
];

export const PLATFORM_LABELS = { web: 'Web', ios: 'iOS', android: 'Android' };

/** Same URLs the API gives for an uploaded image key (see content/images.js). */
export const imageUrls = (key) =>
  key && {
    web: `/media/${key}/1600.webp`,
    mobile: `/media/${key}/900.webp`,
    fallback: `/media/${key}/1600.jpg`,
    mobileFallback: `/media/${key}/900.jpg`,
  };

/** Mirrors the API's ctaTarget: app path, service:<category>[/<code>] or an https URL. */
export function ctaTarget(link) {
  const v = (link || '').trim();
  if (!v) return null;
  if (/^\/(?!\/)[\w\-./?=&%#]*$/.test(v)) return { kind: 'internal', href: v };
  const s = /^service:([a-z0-9-]{2,60})(?:\/([a-z0-9-]{1,60}))?$/.exec(v);
  if (s) return { kind: 'service', href: `/app/buy/${s[1]}${s[2] ? `?service=${s[2]}` : ''}` };
  if (/^https:\/\/[^\s"'<>]+$/.test(v)) return { kind: 'external', href: v };
  return undefined;
}

/** What the app would receive for the banner being edited. */
export function toPreview(f) {
  const cta = f.ctaText && ctaTarget(f.ctaLink);
  return {
    id: 'preview',
    type: f.type,
    placement: f.placement,
    title: f.title || null,
    body: f.body || null,
    cta: cta ? { text: f.ctaText, link: f.ctaLink, ...cta } : null,
    image: f.image
      ? { ...imageUrls(f.image), width: f.imageWidth, height: f.imageHeight, alt: f.imageAlt }
      : null,
    style: f.style,
    dismissible: f.dismissible,
    allowNeverAgain: f.allowNeverAgain,
    frequency: f.frequency,
  };
}

// WCAG relative luminance and contrast ratio, for the marquee colour pickers.
const lum = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
};
export function contrast(a, b) {
  if (!/^#[0-9a-f]{6}$/i.test(a || '') || !/^#[0-9a-f]{6}$/i.test(b || '')) return null;
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return Math.round(((x + 0.05) / (y + 0.05)) * 10) / 10;
}

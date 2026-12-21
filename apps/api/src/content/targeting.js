/**
 * Content engine rules: where a banner can go, who sees it and how often.
 * Pure functions (no database), so they are unit tested on their own.
 */

export const TYPES = ['popup', 'hero', 'inline', 'marquee', 'announcement'];
export const PLATFORMS = ['web', 'ios', 'android'];

/** Allowed placements per type. */
export const PLACEMENTS = {
  popup: { home: 'Dashboard / app home' },
  hero: { landing: 'Landing page slider', dashboard: 'Dashboard promo area / app home' },
  inline: {
    dashboard_services: 'Dashboard, below services',
    purchase_success: 'Payment successful page',
    receipt: 'Receipt',
    app_home: 'App home, between sections',
  },
  marquee: { home: 'Top of dashboard / app home' },
  announcement: { top: 'Top bar (all pages)' },
};

/** Who: anonymous visitors only ever match "all". */
export const AUDIENCES = {
  all: 'Everyone',
  new: 'New customers (signed up in the last N days)',
  tier: 'KYC tiers',
  zero_txn: 'Customers who haven’t bought anything',
  inactive: 'Customers inactive for N days',
  users: 'Specific customers',
};

export const FREQUENCIES = {
  always: 'Every time',
  session: 'Once per visit',
  daily: 'Once a day',
  hours: 'Once every N hours',
  once: 'Once ever',
};

const DAY = 864e5;

/** Draft / Scheduled / Live / Expired / Archived, from status and dates. */
export function liveState(b, now = new Date()) {
  if (b.status === 'archived') return 'archived';
  if (b.status !== 'published') return 'draft';
  if (b.startsAt && new Date(b.startsAt) > now) return 'scheduled';
  if (b.endsAt && new Date(b.endsAt) <= now) return 'expired';
  return 'live';
}

/**
 * Does this customer (or anonymous visitor, `user` null) match the audience?
 * user: { id (public), createdAt, kycTier, purchases, lastPurchaseAt }
 */
export function matchesAudience(audience, user, now = new Date()) {
  const a = audience || { kind: 'all' };
  if (a.kind === 'all') return true;
  if (!user) return false;
  switch (a.kind) {
    case 'new':
      return now - new Date(user.createdAt) <= (a.days || 7) * DAY;
    case 'tier':
      return (a.tiers || []).includes(Number(user.kycTier));
    case 'zero_txn':
      return !user.purchases;
    case 'inactive': {
      const since = user.lastPurchaseAt || user.createdAt;
      return now - new Date(since) >= (a.days || 30) * DAY;
    }
    case 'users':
      return (a.userIds || []).includes(user.id);
    default:
      return false;
  }
}

/**
 * Frequency cap, from this viewer's history with the banner:
 * { lastImpressionAt, impressions, never (ticked "don't show again"), dismissedAt }.
 * "session" is enforced by the client (the server can't see visits); it passes here.
 */
export function withinFrequency(frequency, history = {}, now = new Date()) {
  if (history.never) return false;
  const f = frequency || { kind: 'always' };
  const last = history.lastImpressionAt ? new Date(history.lastImpressionAt) : null;
  switch (f.kind) {
    case 'once':
      return !history.impressions;
    case 'daily':
      return !last || lagosDay(last) !== lagosDay(now);
    case 'hours':
      return !last || now - last >= (f.hours || 24) * 36e5;
    default:
      return true; // always, session
  }
}

/** The Lagos calendar day (UTC+1, no DST) of a moment, as YYYY-MM-DD. */
export function lagosDay(d) {
  return new Date(new Date(d).getTime() + 36e5).toISOString().slice(0, 10);
}

/** Should this viewer see the banner now? */
export function eligible(b, { platform, user, history, now = new Date() }) {
  if (liveState(b, now) !== 'live') return false;
  if (!(b.platforms || []).includes(platform)) return false;
  if (!matchesAudience(b.audience, user, now)) return false;
  // Caps only apply to signed-in viewers; public slides can't be tracked per person.
  if (user && !withinFrequency(b.frequency, history, now)) return false;
  return true;
}

/**
 * Where a CTA goes: an internal route (/app/…), a service deep link
 * (service:<category> or service:<category>/<service code>, opening that purchase form in the
 * web and mobile apps) or an external https URL. Anything else is rejected (undefined).
 */
export function ctaTarget(link) {
  if (!link) return null;
  if (/^\/(?!\/)[\w\-./?=&%#]*$/.test(link)) return { kind: 'internal', href: link };
  const svc = /^service:([a-z0-9-]{2,60})(?:\/([a-z0-9-]{1,60}))?$/.exec(link);
  if (svc)
    return {
      kind: 'service',
      category: svc[1],
      service: svc[2] || null,
      href: `/app/buy/${svc[1]}${svc[2] ? `?service=${svc[2]}` : ''}`,
    };
  if (/^https:\/\/[^\s"'<>]+$/.test(link)) return { kind: 'external', href: link };
  return undefined;
}

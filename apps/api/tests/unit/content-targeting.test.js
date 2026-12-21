import { describe, it, expect } from 'vitest';
import {
  liveState,
  matchesAudience,
  withinFrequency,
  eligible,
  ctaTarget,
  lagosDay,
} from '../../src/content/targeting.js';

const now = new Date('2026-12-21T12:00:00Z');
const hoursAgo = (h) => new Date(now.getTime() - h * 36e5);
const daysAgo = (d) => hoursAgo(d * 24);
const live = {
  status: 'published',
  platforms: ['web', 'ios'],
  audience: { kind: 'all' },
  frequency: { kind: 'always' },
};
const user = { id: 'u-1', createdAt: daysAgo(3), kycTier: 1, purchases: 0, lastPurchaseAt: null };

describe('content targeting', () => {
  it('derives draft / scheduled / live / expired / archived', () => {
    expect(liveState({ status: 'draft' }, now)).toBe('draft');
    expect(liveState({ status: 'archived' }, now)).toBe('archived');
    expect(liveState({ status: 'published', startsAt: hoursAgo(-1) }, now)).toBe('scheduled');
    expect(liveState({ status: 'published', endsAt: hoursAgo(1) }, now)).toBe('expired');
    expect(
      liveState({ status: 'published', startsAt: hoursAgo(1), endsAt: hoursAgo(-1) }, now),
    ).toBe('live');
    // The end is exclusive.
    expect(liveState({ status: 'published', endsAt: now }, now)).toBe('expired');
  });

  it('matches audiences; visitors who are not signed in only see "everyone"', () => {
    expect(matchesAudience({ kind: 'all' }, null, now)).toBe(true);
    expect(matchesAudience({ kind: 'new', days: 7 }, null, now)).toBe(false);
    expect(matchesAudience({ kind: 'new', days: 7 }, user, now)).toBe(true);
    expect(matchesAudience({ kind: 'new', days: 2 }, user, now)).toBe(false);
    expect(matchesAudience({ kind: 'tier', tiers: [2, 3] }, user, now)).toBe(false);
    expect(matchesAudience({ kind: 'tier', tiers: [1] }, user, now)).toBe(true);
    expect(matchesAudience({ kind: 'zero_txn' }, user, now)).toBe(true);
    expect(matchesAudience({ kind: 'zero_txn' }, { ...user, purchases: 2 }, now)).toBe(false);
    // Inactive counts from the last purchase, or from sign-up if they never bought.
    expect(matchesAudience({ kind: 'inactive', days: 30 }, user, now)).toBe(false);
    expect(
      matchesAudience(
        { kind: 'inactive', days: 30 },
        { ...user, createdAt: daysAgo(90), purchases: 1, lastPurchaseAt: daysAgo(31) },
        now,
      ),
    ).toBe(true);
    expect(matchesAudience({ kind: 'users', userIds: ['u-1'] }, user, now)).toBe(true);
    expect(matchesAudience({ kind: 'users', userIds: ['u-2'] }, user, now)).toBe(false);
    expect(matchesAudience({ kind: 'nonsense' }, user, now)).toBe(false);
  });

  it('applies frequency caps from the viewer’s history', () => {
    expect(
      withinFrequency({ kind: 'always' }, { impressions: 9, lastImpressionAt: hoursAgo(0) }, now),
    ).toBe(true);
    expect(withinFrequency({ kind: 'once' }, {}, now)).toBe(true);
    expect(withinFrequency({ kind: 'once' }, { impressions: 1 }, now)).toBe(false);
    expect(
      withinFrequency({ kind: 'hours', hours: 6 }, { lastImpressionAt: hoursAgo(5) }, now),
    ).toBe(false);
    expect(
      withinFrequency({ kind: 'hours', hours: 6 }, { lastImpressionAt: hoursAgo(6) }, now),
    ).toBe(true);
    // "Once a day" follows the Lagos calendar day: 23:30 Lagos and 00:30 Lagos are different days.
    const lagos2330 = new Date('2026-12-20T22:30:00Z');
    const lagos0030 = new Date('2026-12-20T23:30:00Z');
    expect(lagosDay(lagos2330)).toBe('2026-12-20');
    expect(lagosDay(lagos0030)).toBe('2026-12-21');
    expect(withinFrequency({ kind: 'daily' }, { lastImpressionAt: lagos2330 }, lagos0030)).toBe(
      true,
    );
    expect(withinFrequency({ kind: 'daily' }, { lastImpressionAt: lagos0030 }, now)).toBe(false);
    // "Don't show again" beats everything; "session" is enforced by the app.
    expect(withinFrequency({ kind: 'always' }, { never: true }, now)).toBe(false);
    expect(withinFrequency({ kind: 'session' }, { impressions: 3 }, now)).toBe(true);
  });

  it('combines state, platform, audience and frequency', () => {
    const ctx = { platform: 'web', user, history: {}, now };
    expect(eligible(live, ctx)).toBe(true);
    expect(eligible({ ...live, status: 'draft' }, ctx)).toBe(false);
    expect(eligible(live, { ...ctx, platform: 'android' })).toBe(false);
    expect(eligible({ ...live, audience: { kind: 'tier', tiers: [3] } }, ctx)).toBe(false);
    expect(
      eligible({ ...live, frequency: { kind: 'once' } }, { ...ctx, history: { impressions: 1 } }),
    ).toBe(false);
    // Visitors can't be capped (no account), so caps don't hide public slides.
    expect(
      eligible(
        { ...live, frequency: { kind: 'once' } },
        { ...ctx, user: null, history: { impressions: 1 } },
      ),
    ).toBe(true);
  });

  it('accepts app routes, service deep links and https links only', () => {
    expect(ctaTarget('/app/wallet')).toEqual({ kind: 'internal', href: '/app/wallet' });
    expect(ctaTarget('service:airtime')).toMatchObject({
      kind: 'service',
      category: 'airtime',
      href: '/app/buy/airtime',
    });
    expect(ctaTarget('service:data/mtn-data')).toMatchObject({
      service: 'mtn-data',
      href: '/app/buy/data?service=mtn-data',
    });
    expect(ctaTarget('https://example.com/promo')).toMatchObject({ kind: 'external' });
    expect(ctaTarget('http://example.com')).toBeUndefined();
    expect(ctaTarget('javascript:alert(1)')).toBeUndefined();
    expect(ctaTarget('//evil.example')).toBeUndefined();
    expect(ctaTarget('https://x.com/"onmouseover=1')).toBeUndefined();
    expect(ctaTarget(null)).toBeNull();
  });
});

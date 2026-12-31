import { z } from 'zod';
import { HttpError } from '../lib/errors.js';
import { audit } from '../auth/audit.js';
import { getSetting, setSetting } from '../services/settings.js';

/**
 * Admin › Settings. Each editable key has a schema; anything not listed here is managed on
 * its own screen (referrals in Promotions, VTpass sync on the VTpass page, SEO in Content).
 * Money rules (limits, fees) need a written reason, which goes into the audit log.
 */

const kobo = z.number().int().min(0).max(100_000_000_00);
const version = z.string().regex(/^\d+\.\d+\.\d+$/, 'Use a version like 1.4.0');
const fee = z
  .object({
    bps: z.number().int().min(0).max(1000), // ≤ 10%
    flat: kobo,
    flatFrom: kobo,
    cap: kobo.nullable(),
  })
  .strict();
/** A site address for the apps: blank, or https://host (no path). Saved as the bare origin. */
const siteUrl = z
  .string()
  .trim()
  .max(200)
  .refine((u) => {
    if (!u) return true;
    try {
      const x = new URL(u);
      return x.protocol === 'https:' && x.pathname.replace(/\/+$/, '') === '' && !x.search;
    } catch {
      return false;
    }
  }, 'Use the site address, like https://thenineenergy.com')
  .transform((u) => (u ? new URL(u).origin : ''));

export const SETTINGS = {
  // ── Site ──
  'site.name': { group: 'site', label: 'Site name', schema: z.string().trim().min(2).max(60) },
  'site.tagline': { group: 'site', label: 'Tagline', schema: z.string().trim().max(80) },
  'site.contact': {
    group: 'site',
    label: 'Contact details',
    schema: z
      .object({
        phone: z.string().trim().max(30),
        whatsapp: z.string().trim().max(30),
        email: z.string().trim().email().or(z.literal('')),
        address: z.string().trim().max(200),
        hours: z.string().trim().max(80),
      })
      .strict(),
  },
  'site.social': {
    group: 'site',
    label: 'Social links',
    schema: z
      .object(
        Object.fromEntries(
          ['facebook', 'instagram', 'x', 'linkedin', 'tiktok'].map((k) => [
            k,
            z.string().trim().url().startsWith('https://').or(z.literal('')),
          ]),
        ),
      )
      .strict(),
  },
  // Fixed for launch: the ledger, reports and receipts assume naira and Lagos time.
  'site.currency': { group: 'site', label: 'Currency', schema: z.literal('NGN'), locked: true },
  'site.timezone': {
    group: 'site',
    label: 'Time zone',
    schema: z.literal('Africa/Lagos'),
    locked: true,
  },

  // ── Limits ──
  'spend.limits': {
    group: 'limits',
    label: 'Customer limits',
    money: true,
    schema: z.object({ dailyLimit: kobo, maxBalance: kobo.nullable() }).strict(),
  },
  'purchases.limits': {
    group: 'limits',
    label: 'Purchase limits',
    money: true,
    schema: z.object({ maxPerTransaction: kobo.min(10_000) }).strict(),
  },
  'wallet.limits': {
    group: 'limits',
    label: 'Funding limits',
    money: true,
    schema: z
      .object({ minFunding: kobo.min(100), maxFunding: kobo })
      .strict()
      .refine((v) => v.minFunding < v.maxFunding, {
        message: 'The maximum must be above the minimum',
        path: ['maxFunding'],
      }),
  },
  'notifications.thresholds': {
    group: 'limits',
    label: 'Low-balance alert',
    schema: z.object({ lowBalance: kobo }).strict(),
  },
  'scheduled.purchases': {
    group: 'limits',
    label: 'Scheduled purchases',
    schema: z
      .object({
        reminderHoursBefore: z.number().int().min(0).max(72),
        maxActivePerUser: z.number().int().min(1).max(100),
      })
      .strict(),
  },

  // ── Funding fees ──
  'wallet.feeBearer': {
    group: 'funding',
    label: 'Who pays gateway fees',
    money: true,
    schema: z.enum(['customer', 'platform']),
  },
  'wallet.fees': {
    group: 'funding',
    label: 'Funding fees',
    money: true,
    schema: z.object({ checkout: fee, virtual_account: fee }).strict(),
  },
  'wallet.virtualAccounts': {
    group: 'funding',
    label: 'Bank-transfer accounts',
    schema: z
      .object({ enabled: z.boolean(), preferredBank: z.string().regex(/^[a-z0-9-]{2,40}$/) })
      .strict(),
  },

  // ── Security ──
  'auth.lockout': {
    group: 'security',
    label: 'Sign-in lockout',
    schema: z
      .object({
        maxAttempts: z.number().int().min(3).max(20),
        minutes: z.number().int().min(1).max(1440),
      })
      .strict(),
  },
  'auth.pinLockout': {
    group: 'security',
    label: 'Transaction PIN lockout',
    schema: z
      .object({
        maxAttempts: z.number().int().min(3).max(10),
        minutes: z.number().int().min(5).max(1440),
      })
      .strict(),
  },
  'auth.captchaAfterFailures': {
    group: 'security',
    label: 'Captcha after failed sign-ins',
    schema: z.number().int().min(0).max(20),
  },
  'auth.staffRequire2fa': {
    group: 'security',
    label: 'Staff must use two-step sign-in',
    schema: z.boolean(),
  },
  'auth.requireEmailVerification': {
    group: 'security',
    label: 'Customers must verify their email (code at sign-up)',
    schema: z.boolean(),
  },
  'auth.requirePhoneVerification': {
    group: 'security',
    label: 'Customers must verify their phone (SMS code at sign-up)',
    schema: z.boolean(),
  },
  'auth.google': {
    group: 'security',
    label: 'Sign in with Google',
    hint: 'Create an OAuth client ID (Web application) in Google Cloud Console, add this site as an authorised JavaScript origin, and paste the client ID here.',
    schema: z
      .object({
        enabled: z.boolean(),
        clientId: z
          .string()
          .trim()
          .max(200)
          .regex(
            /^$|^[\w-]+\.apps\.googleusercontent\.com$/,
            'Paste a client ID ending in .apps.googleusercontent.com',
          ),
      })
      .strict()
      .refine((v) => !v.enabled || v.clientId, {
        message: 'Add the Google client ID before turning this on',
        path: ['clientId'],
      }),
  },
  'auth.sessions': {
    group: 'security',
    label: 'Session timeout',
    schema: z
      .object({
        rememberDays: z.number().int().min(1).max(30),
        shortHours: z.number().int().min(1).max(72),
        // Must outlast an access token (15 minutes) or active staff would be signed out.
        staffIdleMinutes: z.number().int().min(20).max(720),
      })
      .strict(),
  },

  // ── Platform ──
  'maintenance.enabled': { group: 'platform', label: 'Maintenance mode', schema: z.boolean() },
  'maintenance.message': {
    group: 'platform',
    label: 'Maintenance message',
    schema: z.string().trim().min(5).max(200),
  },
  'app.minVersion': {
    group: 'platform',
    label: 'Minimum mobile app version',
    schema: z.object({ ios: version, android: version }).strict(),
  },
  'app.server': {
    group: 'platform',
    label: 'Mobile app server',
    hint: 'Where the apps send customers. The apps check this each time they open; if the server doesn’t answer they stay where they are. Switching server signs app users out.',
    schema: z
      .object({
        liveUrl: siteUrl,
        testUrl: siteUrl,
        useTest: z.boolean(),
      })
      .strict()
      .refine((v) => !v.useTest || v.testUrl, {
        path: ['testUrl'],
        message: 'Enter the test server URL first',
      }),
  },
  features: {
    group: 'platform',
    label: 'Features',
    schema: z
      .object({
        scheduledPurchases: z.boolean(),
        promoCodes: z.boolean(),
        // Coming soon: delivery ordering isn't built yet, so it can't be switched on.
        gasOil: z.literal(false, {
          error: 'Gas & oil delivery is coming soon. It can’t be switched on yet.',
        }),
      })
      .strict(),
  },
  withdrawals: {
    group: 'platform',
    label: 'Withdrawals of earnings',
    schema: z
      .object({
        enabled: z.boolean(),
        fee: z.number().int().min(0).max(1_000_000),
        min: z.number().int().min(100).max(100_000_000),
        maxPerDay: z.number().int().min(100).max(1_000_000_000),
      })
      .strict(),
  },
  giftShop: {
    group: 'platform',
    label: 'Gift shop',
    schema: z
      .object({
        enabled: z.boolean(),
        // Where customers collect physical gifts; blank uses the contact address.
        pickupAddress: z.string().trim().max(300).optional().default(''),
        pickupHours: z.string().trim().max(120).optional().default(''),
      })
      .strict(),
  },
  goldStars: {
    group: 'platform',
    label: 'Gold Stars (promotion and prize draw)',
    schema: z
      .object({
        enabled: z.boolean(),
        minFunding: z.number().int().min(100).max(100_000_000),
        // A full link, or a page on this site such as /gold-stars-terms.
        termsUrl: z.union([
          z.literal(''),
          z
            .string()
            .trim()
            .max(500)
            .regex(
              /^\/[a-z0-9-/]*$/,
              'Enter a full link (https://…) or a page such as /gold-stars-terms',
            ),
          z
            .string()
            .trim()
            .max(500)
            .url({ protocol: /^https$/, error: 'Enter a full link, starting https://' }),
        ]),
        // The approval or permit number, shown to customers when set.
        permitNumber: z.string().trim().max(100),
      })
      .strict()
      .refine((v) => !v.enabled || v.termsUrl, {
        path: ['enabled'],
        message: 'Add the terms & conditions link before switching it on',
      }),
  },
  marketers: {
    group: 'platform',
    label: 'Marketers',
    schema: z
      .object({
        enabled: z.boolean(),
        minPurchases: z.number().int().min(0).max(1000),
      })
      .strict(),
  },
  resellerApi: {
    group: 'platform',
    label: 'Reseller API',
    schema: z
      .object({
        enabled: z.boolean(),
        requestsPerMinute: z.number().int().min(10).max(1000),
      })
      .strict(),
  },
  'support.sla': {
    group: 'platform',
    label: 'Support reply targets (hours)',
    schema: z
      .object({
        high: z.number().int().min(1).max(72),
        normal: z.number().int().min(1).max(168),
        low: z.number().int().min(1).max(336),
      })
      .strict(),
  },
};

export const GROUPS = [
  { key: 'site', label: 'Site' },
  { key: 'limits', label: 'Limits' },
  { key: 'funding', label: 'Funding fees' },
  { key: 'security', label: 'Security' },
  { key: 'platform', label: 'Platform' },
];

export async function listSettings(db) {
  const rows = await db('settings')
    .leftJoin('audit_logs as a', function join() {
      this.on('a.entity_id', '=', 'settings.key').andOn(
        'a.entity_type',
        '=',
        db.raw('?', ['setting']),
      );
    })
    .whereIn('settings.key', Object.keys(SETTINGS))
    .groupBy('settings.key')
    .select('settings.key', db.raw('MAX(a.created_at) as changed_at'));
  const changed = Object.fromEntries(rows.map((r) => [r.key, r.changed_at]));
  const items = [];
  for (const [key, def] of Object.entries(SETTINGS))
    items.push({
      key,
      group: def.group,
      label: def.label,
      hint: def.hint || null,
      money: Boolean(def.money),
      locked: Boolean(def.locked),
      value: await getSetting(db, key),
      changedAt: changed[key] || null,
    });
  return { groups: GROUPS, items };
}

export async function updateSetting(db, req, key, { value, reason }) {
  const def = SETTINGS[key];
  if (!def) throw new HttpError(404, 'NOT_FOUND', 'Unknown setting.');
  if (def.locked) throw new HttpError(409, 'SETTING_LOCKED', `${def.label} can’t be changed.`);
  const parsed = def.schema.safeParse(value);
  if (!parsed.success) {
    const fields = {};
    for (const i of parsed.error.issues) fields[i.path.join('.') || 'value'] ??= i.message;
    throw new HttpError(422, 'VALIDATION_ERROR', 'Check the highlighted values.', { fields });
  }
  if (def.money && (!reason || reason.trim().length < 5))
    throw new HttpError(422, 'VALIDATION_ERROR', 'Say why this money rule is changing.', {
      fields: { reason: 'Give a reason (5+ characters)' },
    });
  const before = await getSetting(db, key);
  await setSetting(db, key, parsed.data);
  await audit(db, req, {
    action: 'settings.update',
    entityType: 'setting',
    entityId: key,
    before: { value: before },
    after: { value: parsed.data, ...(reason ? { reason: reason.trim() } : {}) },
  });
  return { key, value: parsed.data };
}

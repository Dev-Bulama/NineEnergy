import { EventEmitter } from 'node:events';
import { logger } from '../lib/logger.js';
import { parseJson } from '../lib/json.js';
import { sendEmail, sendSms } from '../messaging/index.js';
import { sendPush } from '../messaging/push.js';

/**
 * Notification centre. Every notification is stored in-app; email and SMS follow the
 * user's preferences. Live delivery uses an in-process bus that the SSE stream listens to;
 * clients poll as a fallback (several API processes on shared hosting don't share the bus).
 */

/** Categories, the channels a user can switch, and their defaults. */
export const PREFERENCES = {
  transactions: {
    label: 'Purchases',
    description: 'Receipts, failures and refunds',
    channels: { email: true, push: true },
  },
  tokens: {
    label: 'Tokens and PINs by SMS',
    description: 'Electricity tokens and exam PINs texted to the phone on the order',
    channels: { sms: true },
  },
  wallet: {
    label: 'Wallet',
    description: 'Funding, cashback, referral bonuses, gift claims and low balance',
    channels: { email: true, push: true },
  },
  reminders: {
    label: 'Scheduled purchases',
    description: 'Reminders before and results after each run',
    channels: { email: true, push: true },
  },
  support: {
    label: 'Support',
    description: 'Replies to your tickets and verification results',
    channels: { email: true, push: true },
  },
  promotions: {
    label: 'Offers and news',
    description: 'Promo codes and announcements',
    channels: { email: false, sms: false, push: false },
  },
};
// Security and account messages (new sign-in, password changes) are always sent.

export function defaultPrefs() {
  return Object.fromEntries(Object.entries(PREFERENCES).map(([k, v]) => [k, { ...v.channels }]));
}

export async function getPrefs(db, userId) {
  const row = await db('user_profiles').where({ user_id: userId }).first('preferences');
  const saved = parseJson(row?.preferences, {})?.notifications || {};
  const prefs = defaultPrefs();
  for (const [cat, channels] of Object.entries(prefs))
    for (const ch of Object.keys(channels))
      if (typeof saved[cat]?.[ch] === 'boolean') channels[ch] = saved[cat][ch];
  return prefs;
}

/** Save preferences; unknown categories/channels are ignored. */
export async function setPrefs(db, userId, input) {
  const prefs = await getPrefs(db, userId);
  for (const [cat, channels] of Object.entries(input || {}))
    for (const [ch, on] of Object.entries(channels || {}))
      if (prefs[cat] && ch in prefs[cat] && typeof on === 'boolean') prefs[cat][ch] = on;
  const row = await db('user_profiles').where({ user_id: userId }).first('preferences');
  const all = { ...parseJson(row?.preferences, {}), notifications: prefs };
  await db('user_profiles')
    .insert({ user_id: userId, preferences: JSON.stringify(all) })
    .onConflict('user_id')
    .merge(['preferences']);
  return prefs;
}

export const bus = new EventEmitter();
bus.setMaxListeners(0);

export const unreadCount = async (db, userId) =>
  Number(
    (await db('notifications').where({ user_id: userId }).whereNull('read_at').count({ n: '*' }))[0]
      .n,
  );

const serialize = (n) => ({
  id: Number(n.id),
  category: n.category,
  type: n.type,
  title: n.title,
  body: n.body,
  link: n.link,
  readAt: n.read_at,
  createdAt: n.created_at,
});
export { serialize as serializeNotification };

/**
 * Store an in-app notification and send email/SMS/push per preferences.
 * @param {{ category, type, title, body, link? }} n
 * @param {{ email?: true|{template, vars}, sms?: {to, template, vars}, always?: boolean,
 *   meta?: {broadcastId} }} delivery
 *   `always` skips preference checks (security messages); `meta` tags the delivery log.
 */
export async function notify(db, userId, n, delivery = {}) {
  const [id] = await db('notifications').insert({
    user_id: userId,
    category: n.category,
    type: n.type,
    title: n.title.slice(0, 150),
    body: n.body.slice(0, 500),
    link: n.link || null,
  });
  const row = await db('notifications').where({ id }).first();
  bus.emit(`user:${userId}`, { notification: serialize(row) });

  const prefs = delivery.always ? null : await getPrefs(db, userId);
  const allowed = (cat, ch) => !prefs || prefs[cat]?.[ch] !== false;
  const jobs = [];
  if (delivery.email && allowed(n.category, 'email')) {
    const user = await db('users').where({ id: userId }).first('email', 'first_name');
    const { template, vars } =
      delivery.email === true
        ? { template: 'notice', vars: { title: n.title, body: n.body, link: n.link } }
        : delivery.email;
    jobs.push(sendEmail(user.email, template, { name: user.first_name, ...vars }, delivery.meta));
  }
  if (delivery.sms && allowed(delivery.sms.category || n.category, 'sms'))
    jobs.push(sendSms(delivery.sms.to, delivery.sms.template, delivery.sms.vars, delivery.meta));
  // Push to the apps: security messages always; others where the category has a push switch
  // that is on. `push: false` keeps one notification in-app only.
  if (delivery.push !== false && (delivery.always || prefs?.[n.category]?.push === true))
    jobs.push(
      sendPush(
        db,
        userId,
        { id: row.id, title: row.title, body: row.body, link: row.link, category: n.category },
        { broadcastId: delivery.meta?.broadcastId },
      ),
    );
  for (const r of await Promise.allSettled(jobs))
    if (r.status === 'rejected')
      logger.warn({ type: n.type, err: r.reason?.message }, 'notification delivery failed');
  return serialize(row);
}

/** Fire-and-forget wrapper for hot paths: a notification failure never fails the caller. */
export function notifyLater(db, userId, n, delivery) {
  return notify(db, userId, n, delivery).catch((err) =>
    logger.warn({ type: n.type, err: err.message }, 'notify failed'),
  );
}

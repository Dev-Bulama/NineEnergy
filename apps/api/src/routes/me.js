import express from 'express';
import { z } from 'zod';
import { HttpError } from '../lib/errors.js';
import { requireAuth, requireVerified } from '../middleware/auth.js';
import {
  bus,
  unreadCount,
  serializeNotification,
  getPrefs,
  setPrefs,
  PREFERENCES,
} from '../notifications/index.js';
import { serializeTransaction, transactionQuery } from '../orders/serialize.js';
import { spentToday } from '../orders/purchase.js';
import { getSetting } from '../services/settings.js';
import { referralSummary } from '../promotions/referrals.js';

/** Signed-in customer: dashboard summary, notification centre, referrals. */
export function meRouter({ db }) {
  const r = express.Router();
  const auth = [requireAuth];
  const verified = [requireAuth, requireVerified({ db })];

  // ── Dashboard ──
  r.get('/dashboard', ...auth, async (req, res) => {
    const uid = req.user.id;
    const wallet = await db('wallets').where({ user_id: uid }).first('balance');
    const counts = await db('transactions')
      .where({ user_id: uid })
      .whereNot('status', 'initiated')
      .select('status')
      .count({ n: '*' })
      .sum({ total: 'total' })
      .groupBy('status');
    const by = Object.fromEntries(
      counts.map((c) => [c.status, { n: Number(c.n), total: Number(c.total || 0) }]),
    );
    const n = (s) => by[s]?.n || 0;
    const finished = n('successful') + n('failed') + n('reversed');
    const day = 86_400_000;
    const window = async (from, to) =>
      Number(
        (
          await db('transactions')
            .where({ user_id: uid })
            .whereNot('status', 'initiated')
            .where('created_at', '>=', new Date(Date.now() - from))
            .where('created_at', '<', new Date(Date.now() - to))
            .count({ c: '*' })
        )[0].c,
      );
    const [last30, prev30] = await Promise.all([window(30 * day, 0), window(60 * day, 30 * day)]);
    const recent = await transactionQuery(db)
      .where('t.user_id', uid)
      .orderBy('t.id', 'desc')
      .limit(5);
    const tiers = await getSetting(db, 'kyc.tiers');
    const tier = Number(req.user.kyc_tier || 1);
    res.set('Cache-Control', 'no-store').json({
      balance: Number(wallet?.balance || 0),
      stats: {
        totalTransactions: Object.values(by).reduce((s, v) => s + v.n, 0),
        successRate: finished ? Math.round((n('successful') / finished) * 1000) / 10 : null,
        totalSpent: by.successful?.total || 0,
        cashback: Number(
          (await db('transactions').where({ user_id: uid }).sum({ s: 'cashback' }))[0].s || 0,
        ),
        // Change in order count, last 30 days vs the 30 before (null when there's no baseline).
        trend: prev30 ? Math.round(((last30 - prev30) / prev30) * 100) : null,
      },
      limits: {
        tier,
        label: tiers[tier]?.label,
        dailyLimit: tiers[tier]?.dailyLimit ?? null,
        spentToday: await spentToday(db, uid),
      },
      recent: recent.map((t) => serializeTransaction(t)),
      unread: await unreadCount(db, uid),
    });
  });

  // ── Notifications ──
  r.get('/notifications', ...auth, async (req, res) => {
    const q = z
      .object({
        before: z.coerce.number().int().positive().optional(),
        limit: z.coerce.number().int().min(1).max(50).default(20),
        unread: z.enum(['1', '0']).optional(),
        category: z.string().max(30).optional(),
      })
      .parse(req.query);
    const base = db('notifications').where({ user_id: req.user.id });
    if (q.before) base.where('id', '<', q.before);
    if (q.unread === '1') base.whereNull('read_at');
    if (q.category) base.where({ category: q.category });
    const rows = await base.orderBy('id', 'desc').limit(q.limit + 1);
    const more = rows.length > q.limit;
    const items = rows.slice(0, q.limit).map(serializeNotification);
    res.set('Cache-Control', 'no-store').json({
      items,
      unread: await unreadCount(db, req.user.id),
      nextBefore: more ? items.at(-1).id : null,
    });
  });

  r.get('/notifications/unread-count', ...auth, async (req, res) => {
    res.set('Cache-Control', 'no-store').json({ unread: await unreadCount(db, req.user.id) });
  });

  const emitCount = async (userId) =>
    bus.emit(`user:${userId}`, { unread: await unreadCount(db, userId) });

  r.post('/notifications/read-all', ...auth, async (req, res) => {
    await db('notifications')
      .where({ user_id: req.user.id })
      .whereNull('read_at')
      .update({ read_at: new Date() });
    await emitCount(req.user.id);
    res.json({ unread: 0 });
  });

  r.post('/notifications/:id/read', ...auth, async (req, res) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const n = await db('notifications').where({ id, user_id: req.user.id }).first('id');
    if (!n) throw new HttpError(404, 'NOT_FOUND', 'Notification not found.');
    await db('notifications').where({ id }).whereNull('read_at').update({ read_at: new Date() });
    await emitCount(req.user.id);
    res.json({ unread: await unreadCount(db, req.user.id) });
  });

  /**
   * Server-sent events: `notification` for each new item and `unread` counts. The stream ends
   * after 10 minutes so the client reconnects with a fresh access token; clients fall back to
   * polling /notifications/unread-count when EventSource fails.
   */
  r.get('/notifications/stream', ...auth, async (req, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      // no-transform keeps the compression middleware from buffering the stream.
      'Cache-Control': 'no-store, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    res.write('retry: 5000\n\n');
    send('unread', { unread: await unreadCount(db, req.user.id) });
    const key = `user:${req.user.id}`;
    const onEvent = (payload) => {
      if (payload.notification) send('notification', payload.notification);
      if (payload.unread != null) send('unread', { unread: payload.unread });
      else
        unreadCount(db, req.user.id).then(
          (u) => send('unread', { unread: u }),
          () => {},
        );
    };
    bus.on(key, onEvent);
    // Banners, pop-ups and the marquee changed: the app refetches /content/placements.
    const onContent = (c) => send('content', c);
    bus.on('content', onContent);
    const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
    const end = setTimeout(() => res.end(), 10 * 60_000);
    req.on('close', () => {
      bus.off(key, onEvent);
      bus.off('content', onContent);
      clearInterval(ping);
      clearTimeout(end);
    });
  });

  r.get('/notifications/preferences', ...auth, async (req, res) => {
    res.json({ preferences: await getPrefs(db, req.user.id), catalogue: PREFERENCES });
  });

  r.put('/notifications/preferences', ...auth, async (req, res) => {
    const body = z
      .record(z.string().max(30), z.record(z.string().max(10), z.boolean()))
      .parse(req.body?.preferences ?? req.body);
    res.json({ preferences: await setPrefs(db, req.user.id, body) });
  });

  // ── Referrals ──
  r.get('/referrals', ...verified, async (req, res) => {
    res.set('Cache-Control', 'no-store').json(await referralSummary(db, req.user));
  });

  return r;
}

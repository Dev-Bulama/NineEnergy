import express from 'express';
import { z } from 'zod';
import { HttpError } from '../lib/errors.js';
import { getSetting } from '../services/settings.js';
import { verifySecret } from '../lib/passwords.js';
import { requireAuth, requireVerified } from '../middleware/auth.js';
import { makeLimiter } from './limits.js';
import { audit } from '../auth/audit.js';
import { getAccess, serializeUser } from '../auth/users.js';
import { saveUpload, sendUpload, removeUpload, IMAGE_TYPES } from '../lib/uploads.js';
import { notifyLater } from '../notifications/index.js';
import { kycStatus, verifyTier2, submitTier3 } from '../kyc/index.js';
import { verifyBeneficiary } from '../orders/purchase.js';
import { loadService } from '../catalogue/service.js';
import { createSchedule, updateSchedule, serializeSchedule } from '../orders/scheduled.js';
import {
  createTicket,
  listTickets,
  getTicket,
  replyTicket,
  closeTicket,
  canReadUpload,
} from '../support/tickets.js';
import { notifyStaff } from '../admin/workQueue.js';

const file = z.object({
  fileName: z.string().trim().max(190).optional(),
  contentBase64: z.string().min(1).max(7_000_000),
});
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine((d) => !Number.isNaN(Date.parse(d)), 'Enter a valid date');

/** Signed-in customer: profile, KYC, beneficiaries, schedules and support. */
export function userRouter({ db, limits }) {
  const r = express.Router();
  const auth = [requireAuth];
  const verified = [requireAuth, requireVerified({ db })];
  const sensitive = makeLimiter('sensitive', limits);

  // ── Profile ──
  r.get('/profile', ...auth, async (req, res) => {
    const p = (await db('user_profiles').where({ user_id: req.user.id }).first()) || {};
    res.set('Cache-Control', 'no-store').json({
      user: await serializeUser(db, req.user),
      profile: {
        dateOfBirth: p.date_of_birth || null,
        address: p.address || null,
        city: p.city || null,
        state: p.state || null,
      },
    });
  });

  r.patch('/profile', ...auth, async (req, res) => {
    const body = z
      .object({
        firstName: z.string().trim().min(1).max(80).optional(),
        lastName: z.string().trim().min(1).max(80).optional(),
        address: z.string().trim().max(255).optional(),
        city: z.string().trim().max(80).optional(),
        state: z.string().trim().max(80).optional(),
      })
      .parse(req.body);
    const nameChange =
      (body.firstName && body.firstName !== req.user.first_name) ||
      (body.lastName && body.lastName !== req.user.last_name);
    // A verified identity fixes the name: it was matched against the BVN/NIN.
    if (nameChange && Number(req.user.kyc_tier) >= 2)
      throw new HttpError(
        409,
        'NAME_LOCKED',
        'Your name was verified with your BVN/NIN. Contact support to change it.',
        { fields: { firstName: 'Verified names can’t be changed here' } },
      );
    const userPatch = {};
    if (body.firstName) userPatch.first_name = body.firstName;
    if (body.lastName) userPatch.last_name = body.lastName;
    if (Object.keys(userPatch).length)
      await db('users').where({ id: req.user.id }).update(userPatch);
    const profilePatch = {};
    for (const k of ['address', 'city', 'state'])
      if (body[k] !== undefined) profilePatch[k] = body[k] || null;
    if (Object.keys(profilePatch).length)
      await db('user_profiles')
        .insert({ user_id: req.user.id, ...profilePatch })
        .onConflict('user_id')
        .merge(Object.keys(profilePatch));
    await audit(db, req, {
      action: 'profile.update',
      entityType: 'user',
      entityId: req.user.public_id,
      after: { ...userPatch, ...profilePatch },
    });
    const user = await db('users').where({ id: req.user.id }).first();
    res.json({ user: await serializeUser(db, user) });
  });

  // Photos: stored privately; served to their owner only. `?kind=customer` is the second photo
  // staff accounts can have for the customer side (the main one shows in the admin console).
  const PHOTO = {
    main: { purpose: 'avatar', column: 'avatar_url', path: '/api/v1/account/avatar?' },
    customer: {
      purpose: 'avatar_customer',
      column: 'customer_avatar_url',
      path: '/api/v1/account/avatar?kind=customer&',
    },
  };
  const photoKind = (req) => (req.query.kind === 'customer' ? PHOTO.customer : PHOTO.main);

  r.put('/account/avatar', ...auth, sensitive, async (req, res) => {
    const kind = photoKind(req);
    const body = file.parse(req.body);
    const up = await saveUpload(db, {
      ownerId: req.user.id,
      purpose: kind.purpose,
      ...body,
      allowed: IMAGE_TYPES,
      maxBytes: 2_000_000,
      field: 'avatar',
    });
    const prev = await db('uploads')
      .where({ owner_id: req.user.id, purpose: kind.purpose })
      .whereNot('id', up.id);
    for (const p of prev) await removeUpload(db, p);
    const url = `${kind.path}v=${up.public_id.slice(0, 8)}`;
    await db('user_profiles')
      .insert({ user_id: req.user.id, [kind.column]: url })
      .onConflict('user_id')
      .merge([kind.column]);
    res.json({ avatarUrl: url });
  });

  r.get('/account/avatar', ...auth, async (req, res) => {
    const up = await db('uploads')
      .where({ owner_id: req.user.id, purpose: photoKind(req).purpose })
      .orderBy('id', 'desc')
      .first();
    if (!up) throw new HttpError(404, 'NOT_FOUND', 'No photo.');
    await sendUpload(res, up);
  });

  r.delete('/account/avatar', ...auth, async (req, res) => {
    const kind = photoKind(req);
    for (const p of await db('uploads').where({ owner_id: req.user.id, purpose: kind.purpose }))
      await removeUpload(db, p);
    await db('user_profiles')
      .where({ user_id: req.user.id })
      .update({ [kind.column]: null });
    res.status(204).end();
  });

  // ── Account deletion request (NDPA). Staff complete it after settling the wallet. ──
  r.post('/account/deletion', ...auth, sensitive, async (req, res) => {
    const body = z
      .object({
        password: z.string().min(1).max(200),
        reason: z.string().trim().max(500).optional(),
      })
      .parse(req.body);
    if (!(await verifySecret(req.user.password_hash, body.password)))
      throw new HttpError(400, 'PASSWORD_INVALID', 'Your password is incorrect.', {
        fields: { password: 'Incorrect password' },
      });
    const pending = await db('account_deletion_requests')
      .where({ user_id: req.user.id, status: 'pending' })
      .first('id');
    if (pending)
      throw new HttpError(
        409,
        'ALREADY_REQUESTED',
        'You’ve already asked us to delete your account.',
      );
    const wallet = await db('wallets').where({ user_id: req.user.id }).first('balance');
    await db('account_deletion_requests').insert({
      user_id: req.user.id,
      reason: body.reason || null,
      wallet_balance: Number(wallet?.balance || 0),
    });
    await db('users').where({ id: req.user.id }).update({ deletion_requested_at: new Date() });
    notifyStaff(db, 'users.write', {
      type: 'staff.deletion_request',
      title: 'Account deletion requested',
      body: `${req.user.first_name} ${req.user.last_name} asked us to delete their account.`,
      link: '/admin/users/deletions',
    });
    await audit(db, req, {
      action: 'account.deletion_request',
      entityType: 'user',
      entityId: req.user.public_id,
    });
    notifyLater(
      db,
      req.user.id,
      {
        category: 'security',
        type: 'deletion_requested',
        title: 'Account deletion requested',
        body: 'We’ve received your request to delete your account. Our team will contact you within 30 days. You can cancel it in Settings until then.',
        link: '/app/settings/profile',
      },
      { always: true, email: true },
    );
    res.status(201).json({ status: 'pending' });
  });

  r.delete('/account/deletion', ...auth, async (req, res) => {
    const n = await db('account_deletion_requests')
      .where({ user_id: req.user.id, status: 'pending' })
      .update({ status: 'cancelled', handled_at: new Date() });
    if (!n) throw new HttpError(404, 'NOT_FOUND', 'No pending request.');
    await db('users').where({ id: req.user.id }).update({ deletion_requested_at: null });
    await audit(db, req, {
      action: 'account.deletion_cancel',
      entityType: 'user',
      entityId: req.user.public_id,
    });
    res.json({ status: 'cancelled' });
  });

  // ── KYC ──
  r.get('/kyc', ...auth, async (req, res) => {
    res.set('Cache-Control', 'no-store').json(await kycStatus(db, req.user));
  });

  r.post('/kyc/tier2', ...verified, sensitive, async (req, res) => {
    const body = z
      .object({
        idType: z.enum(['bvn', 'nin']),
        idNumber: z
          .string()
          .trim()
          .regex(/^\d{11}$/, 'Enter the 11-digit number'),
        dateOfBirth: isoDate,
      })
      .parse(req.body);
    const out = await verifyTier2(db, req.user, body);
    await audit(db, req, {
      action: 'kyc.tier2_verified',
      entityType: 'user',
      entityId: req.user.public_id,
      after: { idType: body.idType, last4: body.idNumber.slice(-4) },
    });
    res.json(out);
  });

  r.post('/kyc/tier3', ...verified, sensitive, async (req, res) => {
    const body = z
      .object({
        address: z.string().trim().min(5).max(255),
        city: z.string().trim().min(2).max(80),
        state: z.string().trim().min(2).max(80),
        idType: z.enum(['passport', 'drivers_licence', 'voters_card', 'nin_slip']),
        document: file,
      })
      .parse(req.body);
    res.status(201).json(await submitTier3(db, req.user, body));
  });

  // ── Beneficiaries ──
  r.post('/beneficiaries', ...verified, async (req, res) => {
    const body = z
      .object({
        service: z.string().trim().max(80),
        beneficiary: z.string().trim().min(3).max(40),
        nickname: z.string().trim().max(60).optional(),
        variation: z.string().trim().max(120).optional(),
      })
      .parse(req.body);
    const { service, fields } = await loadService(db, body.service, { forPurchase: true });
    const bf = fields.find((f) => f.key === 'beneficiary');
    let value = body.beneficiary.replace(/\s+/g, '');
    if (bf?.type === 'phone') {
      const local = value.replace(/^\+?234/, '0');
      if (!/^0[789][01]\d{8}$/.test(local))
        throw new HttpError(422, 'VALIDATION_ERROR', 'Enter a valid Nigerian phone number', {
          fields: { beneficiary: 'Enter a valid Nigerian phone number' },
        });
      value = local;
    }
    let customerName = null;
    if (service.verify !== 'none') {
      const info = await verifyBeneficiary(db, req.user, {
        service: service.code,
        beneficiary: value,
        variation: body.variation,
      });
      if (!info.ok)
        throw new HttpError(422, 'VALIDATION_ERROR', info.message, {
          fields: { beneficiary: info.message },
        });
      customerName = info.customerName || null;
    }
    await db('beneficiaries')
      .insert({
        user_id: req.user.id,
        service_id: service.id,
        beneficiary: value,
        nickname: body.nickname || customerName,
        meta: JSON.stringify({ variation: body.variation || null, customerName }),
        last_used_at: null,
      })
      .onConflict(['user_id', 'service_id', 'beneficiary'])
      .merge(['nickname', 'meta']);
    res.status(201).json({ ok: true, customerName });
  });

  r.patch('/beneficiaries/:id', ...auth, async (req, res) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const { nickname } = z.object({ nickname: z.string().trim().max(60) }).parse(req.body);
    const n = await db('beneficiaries')
      .where({ id, user_id: req.user.id })
      .update({ nickname: nickname || null });
    if (!n) throw new HttpError(404, 'NOT_FOUND', 'Not found.');
    res.json({ ok: true });
  });

  // ── Scheduled purchases ──
  const scheduleQuery = () =>
    db('scheduled_purchases as p')
      .join('services as s', 's.id', 'p.service_id')
      .join('service_categories as c', 'c.id', 's.category_id')
      .leftJoin('service_variations as v', function joinVariation() {
        this.on('v.service_id', 'p.service_id').andOn('v.code', 'p.variation_code');
      })
      .select(
        'p.*',
        's.code as service_code',
        db.raw('COALESCE(s.short_name, s.name) as service_name'),
        's.image_path',
        's.logo_path',
        'c.slug as category_slug',
        'v.name as variation_name',
      );

  r.get('/scheduled-purchases', ...auth, async (req, res) => {
    const rows = await scheduleQuery()
      .where('p.user_id', req.user.id)
      .whereNot('p.status', 'cancelled')
      .orderByRaw("FIELD(p.status, 'active', 'paused', 'completed')")
      .orderBy('p.next_run_at');
    res.set('Cache-Control', 'no-store').json({ items: rows.map(serializeSchedule) });
  });

  r.post('/scheduled-purchases', ...verified, sensitive, async (req, res) => {
    if ((await getSetting(db, 'features'))?.scheduledPurchases === false)
      throw new HttpError(403, 'FEATURE_OFF', 'Scheduled purchases are switched off right now.');
    const body = z
      .object({
        service: z.string().trim().max(80),
        variation: z.string().trim().max(120).optional(),
        beneficiary: z.string().trim().max(40),
        phone: z.string().trim().max(20).optional(),
        amount: z.number().int().positive().optional(),
        subscriptionType: z.enum(['renew', 'change']).optional(),
        quantity: z.number().int().min(1).max(10).optional(),
        frequency: z.enum(['once', 'daily', 'weekly', 'monthly']),
        dayOfWeek: z.number().int().min(0).max(6).optional(),
        dayOfMonth: z.number().int().min(1).max(28).optional(),
        timeOfDay: z
          .string()
          .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM')
          .optional(),
        startDate: isoDate.optional(),
        label: z.string().trim().max(80).optional(),
        pin: z.string().regex(/^\d{4}$/, 'Enter your 4-digit PIN'),
      })
      .refine((b) => b.frequency !== 'weekly' || b.dayOfWeek != null, {
        message: 'Choose a day',
        path: ['dayOfWeek'],
      })
      .refine((b) => b.frequency !== 'monthly' || b.dayOfMonth != null, {
        message: 'Choose a day',
        path: ['dayOfMonth'],
      })
      .refine((b) => b.frequency !== 'once' || b.startDate, {
        message: 'Choose a date',
        path: ['startDate'],
      })
      .parse(req.body);
    const s = await createSchedule(db, req.user, body);
    await audit(db, req, {
      action: 'schedule.create',
      entityType: 'scheduled_purchase',
      entityId: s.id,
      after: { frequency: s.frequency, beneficiary: s.beneficiary, amount: s.amount },
    });
    res
      .status(201)
      .json({ schedule: serializeSchedule(await scheduleQuery().where('p.id', s.id).first()) });
  });

  r.patch('/scheduled-purchases/:id', ...auth, async (req, res) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const body = z
      .object({
        status: z.enum(['active', 'paused', 'cancelled']).optional(),
        label: z.string().trim().max(80).optional(),
      })
      .parse(req.body);
    await updateSchedule(db, req.user, id, body);
    res.json({ schedule: serializeSchedule(await scheduleQuery().where('p.id', id).first()) });
  });

  // ── Support ──
  const ticketFiles = z.array(file).max(3).optional();
  r.get('/support/tickets', ...auth, async (req, res) => {
    res.set('Cache-Control', 'no-store').json({ items: await listTickets(db, req.user) });
  });
  r.post('/support/tickets', ...auth, sensitive, async (req, res) => {
    const body = z
      .object({
        subject: z.string().trim().min(3).max(150),
        category: z.enum(['transaction', 'wallet', 'account', 'kyc', 'other']),
        transactionReference: z.string().trim().max(40).optional(),
        message: z.string().trim().min(10, 'Tell us a little more (10+ characters)').max(5000),
        attachments: ticketFiles,
      })
      .parse(req.body);
    res.status(201).json({ ticket: await createTicket(db, req.user, body) });
  });
  r.get('/support/tickets/:reference', ...auth, async (req, res) => {
    res
      .set('Cache-Control', 'no-store')
      .json({ ticket: await getTicket(db, req.user, String(req.params.reference).slice(0, 20)) });
  });
  r.post('/support/tickets/:reference/messages', ...auth, async (req, res) => {
    const body = z
      .object({ message: z.string().trim().min(1).max(5000), attachments: ticketFiles })
      .parse(req.body);
    res.status(201).json({
      ticket: await replyTicket(db, req.user, String(req.params.reference).slice(0, 20), body),
    });
  });
  r.post('/support/tickets/:reference/close', ...auth, async (req, res) => {
    res.json({
      ticket: await closeTicket(db, req.user, String(req.params.reference).slice(0, 20)),
    });
  });

  /** Private file download: owner, the ticket's customer, or staff. */
  r.get('/uploads/:id', ...auth, async (req, res) => {
    const up = await db('uploads')
      .where({ public_id: String(req.params.id).slice(0, 36) })
      .first();
    if (!up) throw new HttpError(404, 'NOT_FOUND', 'File not found.');
    const { isStaff, permissions } = await getAccess(db, req.user.id);
    if (!(await canReadUpload(db, req.user, up, { isStaff, permissions })))
      throw new HttpError(404, 'NOT_FOUND', 'File not found.');
    await sendUpload(res, up, { inline: req.query.download !== '1' });
  });

  return r;
}

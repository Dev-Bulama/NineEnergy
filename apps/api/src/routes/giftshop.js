import express from 'express';
import { z } from 'zod';
import {
  requireAuth,
  requireVerified,
  requireStaff,
  requirePermission,
  requireAnyPermission,
} from '../middleware/auth.js';
import { audit } from '../auth/audit.js';
import {
  adminFilters,
  createItem,
  deleteItem,
  listItems,
  listRedemptions,
  myGiftShop,
  progressPhysical,
  publicCatalogue,
  redeem,
  rejectClaim,
  sendGift,
  updateItem,
} from '../giftshop/index.js';
import {
  approveVoucher,
  claimVoucher,
  createVoucher,
  listVouchers,
  voucherRecipients,
  previewAudience,
  rejectVoucher,
} from '../giftshop/vouchers.js';

/** The customer's gift shop and Admin › Gift shop (items and claims). */
export function giftShopRouter({ db }) {
  const r = express.Router();
  const customer = [requireAuth, requireVerified({ db })];

  r.get('/gift-shop/catalogue', async (_req, res) => {
    res.set('Cache-Control', 'public, max-age=60').json(await publicCatalogue(db));
  });

  r.get('/gift-shop', ...customer, async (req, res) => {
    res.set('Cache-Control', 'no-store').json(await myGiftShop(db, req.user.id));
  });

  r.post('/gift-shop/vouchers/:id/claim', ...customer, async (req, res) => {
    const out = await claimVoucher(db, req.user.id, z.uuid().parse(req.params.id));
    await audit(db, req, {
      action: 'gift.voucher.claim',
      entityType: 'gift_voucher',
      entityId: req.params.id,
      after: { points: out.points },
    });
    res.json({ ...out, shop: await myGiftShop(db, req.user.id) });
  });

  r.post('/gift-shop/redeem', ...customer, async (req, res) => {
    const claim = await redeem(db, req.user, req.body || {});
    await audit(db, req, {
      action: 'gift.redeem',
      entityType: 'gift_redemption',
      entityId: claim.reference,
      after: { item: claim.item, points: claim.points },
    });
    res.status(201).json(claim);
  });

  const ops = [requireStaff({ db }), requirePermission('giftshop.manage')];
  const id = (req) => z.uuid().parse(req.params.id);
  const ref = (req) =>
    z
      .string()
      .regex(/^[A-Z0-9-]{6,40}$/)
      .parse(String(req.params.ref || '').toUpperCase());

  r.get('/admin/gift-shop/items', ...ops, async (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ items: await listItems(db, { admin: true }) });
  });

  r.post('/admin/gift-shop/items', ...ops, async (req, res) => {
    const item = await createItem(db, req.body || {});
    await audit(db, req, {
      action: 'gift_item.create',
      entityType: 'gift_item',
      entityId: item.id,
      after: item,
    });
    res.status(201).json(item);
  });

  r.put('/admin/gift-shop/items/:id', ...ops, async (req, res) => {
    const { before, after } = await updateItem(db, id(req), req.body || {});
    await audit(db, req, {
      action: 'gift_item.update',
      entityType: 'gift_item',
      entityId: after.id,
      before,
      after,
    });
    res.json(after);
  });

  r.delete('/admin/gift-shop/items/:id', ...ops, async (req, res) => {
    const item = await deleteItem(db, id(req));
    await audit(db, req, {
      action: 'gift_item.delete',
      entityType: 'gift_item',
      entityId: item.id,
      before: item,
    });
    res.status(204).end();
  });

  r.get('/admin/gift-shop/redemptions', ...ops, async (req, res) => {
    res
      .set('Cache-Control', 'no-store')
      .json(await listRedemptions(db, adminFilters.parse(req.query)));
  });

  r.post('/admin/gift-shop/redemptions/:ref/send', ...ops, async (req, res) => {
    const claim = await sendGift(db, ref(req), req.user.id);
    await audit(db, req, {
      action: 'gift.send',
      entityType: 'gift_redemption',
      entityId: claim.reference,
      after: { status: claim.status, transaction: claim.transaction },
    });
    res.json(claim);
  });

  r.post('/admin/gift-shop/redemptions/:ref/progress', ...ops, async (req, res) => {
    const claim = await progressPhysical(db, ref(req), req.body || {}, req.user.id);
    await audit(db, req, {
      action: `gift.${claim.status}`,
      entityType: 'gift_redemption',
      entityId: claim.reference,
      after: { status: claim.status, note: claim.note },
    });
    res.json(claim);
  });

  r.post('/admin/gift-shop/redemptions/:ref/reject', ...ops, async (req, res) => {
    const claim = await rejectClaim(db, ref(req), req.body || {}, req.user.id);
    await audit(db, req, {
      action: 'gift.reject',
      entityType: 'gift_redemption',
      entityId: claim.reference,
      after: { status: claim.status, note: claim.note },
    });
    res.json(claim);
  });

  // Vouchers: one staff member creates a send (vouchers.send), another approves it.
  const sender = [requireStaff({ db }), requireAnyPermission('vouchers.send', 'vouchers.approve')];
  const maker = [requireStaff({ db }), requirePermission('vouchers.send')];
  const checker = [requireStaff({ db }), requirePermission('vouchers.approve')];

  r.get('/admin/gift-vouchers', ...sender, async (req, res) => {
    res.set('Cache-Control', 'no-store').json(await listVouchers(db, req.user.id));
  });
  r.get('/admin/gift-vouchers/:id/recipients', ...sender, async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    res.set('Cache-Control', 'no-store').json(await voucherRecipients(db, id, req.query));
  });
  r.post('/admin/gift-vouchers/preview', ...maker, async (req, res) => {
    res.json(await previewAudience(db, req.body?.audience));
  });
  r.post('/admin/gift-vouchers', ...maker, async (req, res) => {
    const v = await createVoucher(db, req.user, req.body || {});
    await audit(db, req, {
      action: 'gift.voucher.create',
      entityType: 'gift_voucher',
      entityId: v.id,
      after: { title: v.title, points: v.points, audience: v.audienceLabel, claimBy: v.claimBy },
    });
    res.status(201).json(v);
  });
  r.post('/admin/gift-vouchers/:id/approve', ...checker, async (req, res) => {
    const v = await approveVoucher(db, req.user, id(req));
    await audit(db, req, {
      action: 'gift.voucher.approve',
      entityType: 'gift_voucher',
      entityId: v.id,
      after: { recipients: v.recipients, points: v.points },
    });
    res.json(v);
  });
  // The approver rejects it, or the creator withdraws it (status "cancelled").
  r.post('/admin/gift-vouchers/:id/reject', ...sender, async (req, res) => {
    const v = await rejectVoucher(db, req.user, id(req), req.body || {});
    await audit(db, req, {
      action: `gift.voucher.${v.status === 'cancelled' ? 'cancel' : 'reject'}`,
      entityType: 'gift_voucher',
      entityId: v.id,
      after: { note: v.note },
    });
    res.json(v);
  });

  return r;
}

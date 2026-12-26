import express from 'express';
import { z } from 'zod';
import {
  requireAuth,
  requireVerified,
  requireStaff,
  requirePermission,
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
  redeem,
  rejectClaim,
  sendGift,
  updateItem,
} from '../giftshop/index.js';

/** The customer's gift shop and Admin › Gift shop (items and claims). */
export function giftShopRouter({ db }) {
  const r = express.Router();
  const customer = [requireAuth, requireVerified({ db })];

  r.get('/gift-shop', ...customer, async (req, res) => {
    res.set('Cache-Control', 'no-store').json(await myGiftShop(db, req.user.id));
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

  return r;
}

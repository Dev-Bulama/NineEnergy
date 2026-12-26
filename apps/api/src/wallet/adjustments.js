import { HttpError } from '../lib/errors.js';
import { audit } from '../auth/audit.js';
import { ensureWallet, postJournal, systemAccountId } from './ledger.js';
import { notifyStaff } from '../admin/workQueue.js';
import { formatNaira } from '@nine/shared';

/**
 * Manual wallet credit/debit with maker-checker: one staff member requests, a different one
 * (with wallet.credit.approve) approves. Nothing touches the ledger until approval.
 */
export async function requestAdjustment(db, req, { userId, direction, amount, reason }) {
  const user = await db('users').where({ public_id: userId }).first('id', 'public_id');
  if (!user) throw new HttpError(404, 'NOT_FOUND', 'User not found.');
  await ensureWallet(db, user.id);
  const [id] = await db('manual_adjustments').insert({
    user_id: user.id,
    direction,
    amount,
    reason,
    requested_by: req.user.id,
  });
  await audit(db, req, {
    action: 'wallet.adjustment_request',
    entityType: 'manual_adjustment',
    entityId: id,
    after: { user: user.public_id, direction, amount, reason },
  });
  notifyStaff(
    db,
    'wallet.credit.approve',
    {
      type: 'staff.adjustment_request',
      title: `Wallet ${direction} waiting for approval`,
      body: `${formatNaira(amount)}: ${reason}`.slice(0, 500),
      link: '/admin/wallet',
    },
    { except: req.user.id },
  );
  return db('manual_adjustments').where({ id }).first();
}

export async function decideAdjustment(db, req, id, { approve, note }) {
  const result = await db.transaction(async (trx) => {
    const adj = await trx('manual_adjustments').where({ id }).forUpdate().first();
    if (!adj) throw new HttpError(404, 'NOT_FOUND', 'Adjustment not found.');
    if (adj.status !== 'pending')
      throw new HttpError(409, 'ALREADY_DECIDED', `This request was already ${adj.status}.`);
    if (Number(adj.requested_by) === Number(req.user.id)) {
      throw new HttpError(
        403,
        'MAKER_CHECKER',
        'A different staff member must approve your own request.',
      );
    }
    let ledgerId = null;
    if (approve) {
      const wallet = await trx('wallets').where({ user_id: adj.user_id }).first('account_id');
      const signed = adj.direction === 'credit' ? Number(adj.amount) : -Number(adj.amount);
      const posted = await postJournal(trx, {
        type: adj.direction === 'credit' ? 'manual_credit' : 'manual_debit',
        description: `Manual ${adj.direction}: ${adj.reason}`,
        sourceType: 'manual_adjustment',
        sourceId: adj.id,
        createdBy: req.user.id,
        lines: [
          { accountId: wallet.account_id, amount: signed },
          { accountId: await systemAccountId(trx, 'manualAdjustments'), amount: -signed },
        ],
      });
      ledgerId = posted.id;
    }
    await trx('manual_adjustments')
      .where({ id })
      .update({
        status: approve ? 'approved' : 'rejected',
        decided_by: req.user.id,
        decided_at: trx.fn.now(),
        decision_note: note || null,
        ledger_transaction_id: ledgerId,
      });
    return { before: adj, status: approve ? 'approved' : 'rejected' };
  });
  await audit(db, req, {
    action: approve ? 'wallet.adjustment_approve' : 'wallet.adjustment_reject',
    entityType: 'manual_adjustment',
    entityId: id,
    before: { status: 'pending' },
    after: { status: result.status, note: note || null },
  });
  return db('manual_adjustments').where({ id }).first();
}

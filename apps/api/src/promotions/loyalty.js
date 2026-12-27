/**
 * Loyalty points (points turned into wallet money) were removed: gift points, spent only in the
 * gift shop, are the one reward. Points earned before then stay in loyalty_points as history;
 * if one of those orders is reversed, its points are reversed here.
 *
 * When a delivered order is reversed, its points go too. Runs inside the reversal.
 */
export async function reversePoints(trx, t) {
  const earned = await trx('loyalty_points').where({ transaction_id: t.id, type: 'earn' }).first();
  if (!earned) return;
  await trx('loyalty_points')
    .insert({
      user_id: earned.user_id,
      type: 'reverse',
      points: -earned.points,
      transaction_id: t.id,
      description: `Reversed: ${t.reference}`,
    })
    .onConflict(['transaction_id', 'type'])
    .ignore();
}

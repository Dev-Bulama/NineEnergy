import { hashSecret, verifySecret } from '../lib/passwords.js';
import { HttpError } from '../lib/errors.js';
import { getSetting } from '../services/settings.js';

export async function setPin(db, userId, pin) {
  const pin_hash = await hashSecret(pin);
  await db('transaction_pins')
    .insert({ user_id: userId, pin_hash, failed_attempts: 0, locked_until: null })
    .onConflict('user_id')
    .merge(['pin_hash', 'failed_attempts', 'locked_until']);
}

/**
 * Verify a transaction PIN with lockout. Throws 400 PIN_INVALID (with attemptsLeft),
 * 423 PIN_LOCKED, or 409 PIN_NOT_SET. Used by purchases (Stage 5) and PIN change.
 */
export async function verifyPin(db, userId, pin) {
  const row = await db('transaction_pins').where({ user_id: userId }).first();
  if (!row) throw new HttpError(409, 'PIN_NOT_SET', 'Set a transaction PIN first.');
  if (row.locked_until && new Date(row.locked_until).getTime() > Date.now()) {
    const mins = Math.ceil((new Date(row.locked_until).getTime() - Date.now()) / 60_000);
    throw new HttpError(
      423,
      'PIN_LOCKED',
      `Too many wrong PIN attempts. Try again in ${mins} min or reset your PIN.`,
    );
  }
  if (/^\d{4}$/.test(pin) && (await verifySecret(row.pin_hash, pin))) {
    if (row.failed_attempts)
      await db('transaction_pins')
        .where({ user_id: userId })
        .update({ failed_attempts: 0, locked_until: null });
    return true;
  }
  const { maxAttempts, minutes } = await getSetting(db, 'auth.pinLockout');
  const failed = row.failed_attempts + 1;
  if (failed >= maxAttempts) {
    await db('transaction_pins')
      .where({ user_id: userId })
      .update({ failed_attempts: 0, locked_until: new Date(Date.now() + minutes * 60_000) });
    throw new HttpError(
      423,
      'PIN_LOCKED',
      `Too many wrong PIN attempts. Try again in ${minutes} min or reset your PIN.`,
    );
  }
  await db('transaction_pins').where({ user_id: userId }).update({ failed_attempts: failed });
  throw new HttpError(400, 'PIN_INVALID', 'Incorrect PIN.', { attemptsLeft: maxAttempts - failed });
}

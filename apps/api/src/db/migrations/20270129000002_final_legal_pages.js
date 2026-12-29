import { TERMS_BODY, REFUND_BODY } from '../../content/legal.js';

/**
 * Sites already running: the final Terms of Service and Refund Policy replace the DRAFT
 * placeholders (only pages nobody has edited), and the Privacy Policy loses its mentions of
 * cashback, withdrawals and ID checks, which the platform no longer has. Sentences staff have
 * changed are left alone.
 */
const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
const DRAFT = 'DRAFT: This page is a placeholder';

const PRIVACY_FIXES = [
  [
    'Account details: your name, email address, phone number and password (stored only as a secure hash, never in readable form).',
    'Account details: your name, email address, phone number and password (stored only as a secure hash, never in readable form). If you sign in with Google, we receive your name, email address and Google account ID from Google.',
  ],
  [
    'Wallet and payment details: wallet funding, purchases, refunds, cashback, referral rewards and withdrawals. Card payments are handled by our payment partner; we never see or store your full card number or CVV.',
    'Wallet and payment details: wallet funding, purchases, refunds, gift points, vouchers and referral rewards. Card payments are handled by our payment partner; we never see or store your full card number or CVV.',
  ],
  [
    'Bank details for withdrawals: bank name, account number and account name.',
    'Gift claims: the phone number a gift is sent to and, for gifts collected at our office, the name of the person collecting it.',
  ],
  [
    'Identity verification (only if you upgrade your account tier): your ID type and number. The number is encrypted, and only the last four digits are shown to our staff.',
    'Profile photo, if you choose to add one.',
  ],
  [
    'Technical data: app version, device type, notification tokens and, with your consent, cookies that help us understand how the site is used.',
    'Technical data: app version, device type, notification tokens and, with your consent, cookies that help us understand how the site is used. If you turn on fingerprint sign-in, your fingerprint stays on your phone: we never receive it.',
  ],
];
const PRIVACY_ADD_AFTER = [
  'Profile photo, if you choose to add one.',
  'Bank details, only if you close your account and ask us to pay out your wallet balance.',
];
const PRIVACY_DROP = 'Identity-verification partners, when you upgrade your account tier.';

async function replaceDraft(knex, slug, body) {
  const page = await knex('cms_pages').where({ slug, locale: 'en' }).first('id', 'body');
  if (page && JSON.stringify(parse(page.body)).includes(DRAFT))
    await knex('cms_pages')
      .where({ id: page.id })
      .update({ body: JSON.stringify(body), updated_at: knex.fn.now() });
}

export function fixPrivacy(body) {
  return body.map((b) => {
    if (!Array.isArray(b.items)) {
      const hit = PRIVACY_FIXES.find(([from]) => b.text === from);
      return hit ? { ...b, text: hit[1] } : b;
    }
    const items = [];
    for (const item of b.items) {
      if (item === PRIVACY_DROP) continue;
      const hit = PRIVACY_FIXES.find(([from]) => item === from);
      items.push(hit ? hit[1] : item);
      if (hit && hit[1] === PRIVACY_ADD_AFTER[0]) items.push(PRIVACY_ADD_AFTER[1]);
    }
    return { ...b, items };
  });
}

export async function up(knex) {
  await replaceDraft(knex, 'terms', TERMS_BODY);
  await replaceDraft(knex, 'refund-policy', REFUND_BODY);
  const privacy = await knex('cms_pages')
    .where({ slug: 'privacy', locale: 'en' })
    .first('id', 'body');
  if (privacy) {
    const before = parse(privacy.body);
    const after = fixPrivacy(before);
    if (JSON.stringify(after) !== JSON.stringify(before))
      await knex('cms_pages')
        .where({ id: privacy.id })
        .update({ body: JSON.stringify(after), updated_at: knex.fn.now() });
  }
}

/** Legal text isn't put back to a placeholder: going down leaves the pages as they are. */
export async function down() {}

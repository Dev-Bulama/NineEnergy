# Stage 6 — User dashboard

**Status:** ✅ green · **Branch:** `stage/06-user-dashboard` → merged to `develop` · **Tag:** `v0.6.0`

## What was built

### Data (migration `20261224000001_user_features`)

- **Notifications:** `notifications` (per-user feed with category, link, read time).
- **KYC:** `users.kyc_tier` (default 1) and `kyc_submissions`. ID numbers are stored
  **encrypted** (`id_number_enc`) plus the last 4 digits and an HMAC (`id_hash`), so one
  BVN/NIN can't verify two accounts and the number is never readable in the database.
- **Files:** `uploads` (private files: avatars, KYC documents, ticket attachments).
- **Promotions:** `referral_rewards` (one per referee), `promo_codes`, `promo_redemptions`
  (one per transaction, `applied` / `released`), `cashback_rules`.
- **Schedules:** `scheduled_purchases`.
- **Support:** `support_tickets`, `ticket_messages`.
- **Account deletion:** `account_deletion_requests`.
- **Orders:** `transactions.promo_discount`, `cashback`, `scheduled_purchase_id`. New
  channel `schedule`. New ledger types `cashback`, `cashback_reversal`, `referral`.

### Notifications (`apps/api/src/notifications/`)

- One `notify()` call writes the in-app notification and, by the customer's preferences,
  sends email and SMS. Security notices (new device, password change) always send.
- Preferences per category: transactions, tokens, wallet, reminders, support, promotions
  (promotions off by default). Stored in `user_profiles.preferences`.
- **Live updates without Firebase:** `GET /me/notifications/stream` is a server-sent event
  stream (25 s keep-alive, closes after 10 min and the browser reconnects). If the stream
  can't connect, the web app polls the unread count every 30 s.
- Low-balance alert when a purchase takes the wallet under the threshold (setting
  `notifications.thresholds`).

### Dashboard (mockup 04)

- `GET /me/dashboard`: balance, transaction count, success rate, total spent, recent
  transactions, today's spend against the daily limit, and setup tasks.
- New app shell: sidebar at desktop (Dashboard, Buy utilities, Transactions, Wallet,
  Scheduled, Refer & earn, Notifications with unread badge, Support, Settings, Admin for
  staff), drawer on tablet/mobile, bell with live count, user menu.
- Wallet strip with hide-balance toggle, services grid, recent transactions, promo panel,
  help strip and "finish setting up" tasks (PIN, two-step verification, KYC).

### Buying (mockups 05 and 06)

- Page header with icon and subtitle (electricity uses the pylon banner from the mockup),
  numbered "1. Enter details" / "2. Review & Confirm" cards, a main **Check & continue** /
  **Proceed to pay** button in the form, a meter tip, a delivery note and a trust strip.
  Airtime presets now go up to ₦10,000.
- **Promo codes:** "Have a promo code?" in the summary. The quote shows the promo
  discount on its own line. A rejected code is cleared with the reason and never blocks
  the order. The code is re-checked under a row lock when the order is placed, so usage
  limits hold when two orders race.
- **Repeat this automatically:** turns the current order into a schedule (once, daily,
  weekly or monthly, at a Lagos time), confirmed once with the PIN.
- Receipts show the promo discount, total paid and cashback, and a **Report an issue** link
  that opens a ticket with the transaction attached.

### Limits and KYC (`apps/api/src/kyc/`)

- **Daily spend limit** per tier, checked inside the purchase transaction (`DAILY_LIMIT`).
  The day runs from midnight Lagos time.
- **Maximum wallet balance** per tier, checked before card checkout (`BALANCE_LIMIT`).
- **Tier 2:** BVN or NIN, checked with Dojah (admin-entered keys, encrypted) or a sandbox
  outside production. The name and date of birth must match the account. 5 attempts a day.
  After Tier 2, the name can only be changed by support.
- **Tier 3:** address and a photo ID document. Staff approve it (the review screen comes
  in Stage 7).

### Promotions (`apps/api/src/promotions/`)

- **Referrals:** each user has a code and a `/signup?ref=CODE` link. The referrer is paid
  when the referee first funds their wallet with at least the minimum (or first buys,
  depending on the setting). One reward per referee.
- **Cashback:** rules by service, then category, then a global rule. Paid into the wallet
  after a successful purchase and taken back if the purchase is later reversed.
- **Promo codes:** percent (with a cap) or flat, minimum amount, service or category,
  usage limits, per-user limits, first-purchase-only and dates. Released if the order is
  refunded.

### Scheduled purchases (`apps/api/src/orders/scheduled.js`)

- A job runs every minute and claims due schedules with a row lock. Each run uses the
  idempotency key `sched-{id}-{runAt}`, so a retry can't buy twice.
- If the wallet is short, the run is skipped and the customer is told. A reminder is sent
  the day before (every 30 min job, setting `scheduled.purchases`).
- Web: list with pause, resume and cancel. Max 20 active schedules per user.

### Support tickets (`apps/api/src/support/`)

- Open a ticket (topic, optional transaction reference, message, up to 3 JPG/PNG/WebP/PDF
  files of 5 MB each), reply, close. Staff replies show as "Support team".
- Files are checked by their content (not the name), stored outside the web root with
  0600 permissions, and served only to the owner or staff with `no-store` and `nosniff`.

### Account

- **Settings** tabs: Profile, Security, Verification & limits, Notifications, Saved
  numbers. `/app/settings` opens Profile.
- Profile photo upload and removal; name, address, city and state.
- **Account deletion is a request**, confirmed with the password and audit-logged. Staff
  handle it in Stage 7. The customer can cancel it while it's pending.
- Saved numbers: add, rename, delete, and "Buy" pre-fills the purchase form.

## Results

| Check                                      | Result                                             |
| ------------------------------------------ | -------------------------------------------------- |
| Lint (`eslint --max-warnings=0`), Prettier | ✅                                                 |
| Unit (shared / api / web)                  | ✅ 24 / 53 / 31                                    |
| Integration (MySQL `nine_test`)            | ✅ 102 (14 new in `user.test.js`)                  |
| E2E (Playwright, 1440 / 768 / 390)         | ✅ 166 passed, 5 skipped (viewport-specific tests) |
| Production bundle has no dev pages         | ✅                                                 |

New e2e suite `tests/e2e/user.spec.js` runs at all three viewports, with axe checks
(WCAG 2.1 AA, no serious or critical issues) and no horizontal scroll on every screen:

- Dashboard balance, airtime with a rejected then accepted promo code, receipt, and
  notifications (mark all as read).
- Schedule a purchase (wrong PIN first), pause, resume, cancel.
- Support ticket with a validation error, an attachment, a reply and closing.
- Referral code and link.
- Profile save, a KYC name mismatch, notification preferences, saved numbers, and the
  `/app/settings` redirect.

Bugs found by the new tests and fixed:

- A second promo code applied within 300 ms of a rejected one was dropped, because the
  debounced quote still carried the old code. The rejection now only counts for the code
  the quote was asked about.
- Dashboard stats used `<dl>` without `<dt>`/`<dd>`. The hidden avatar file input had no
  label. Both were axe "serious" issues.

## Screenshots

`docs/screenshots/stage-06-user/` at 1440, 768 and 390 wide (`scripts/shots-stage-06.mjs`):

- `dashboard-empty`, `dashboard`
- `buy-airtime`, `buy-airtime-promo`, `receipt-promo`
- `buy-electricity`, `buy-electricity-verified`
- `schedule-modal`, `scheduled`
- `notifications`
- `support`, `support-new`, `support-thread`
- `referrals`
- `settings-profile`, `settings-verification`, `settings-notifications`,
  `settings-beneficiaries`, `settings-security`
- `nav-drawer` (768 and 390)

## ⚠️ Money rules: please confirm

These are placeholders. Each is a setting, so changing it needs no code.

1. **KYC limits** (`kyc.tiers`):

   | Tier | Needs                    | Daily spend | Max wallet balance |
   | ---- | ------------------------ | ----------- | ------------------ |
   | 1    | Verified email and phone | ₦50,000     | ₦300,000           |
   | 2    | BVN or NIN               | ₦200,000    | ₦500,000           |
   | 3    | Address and photo ID     | ₦5,000,000  | No limit           |

2. **The balance cap only stops card checkout.** Bank transfers to a customer's dedicated
   account can't be refused, so they are always credited, even over the cap.
3. **Referrals** (`referrals`): on, ₦100 to the referrer when the referee first funds with
   ₦1,000 or more; ₦0 to the referee.
4. **Who pays for promotions:** promo discounts reduce our revenue on that sale (the
   customer is charged and refunded the discounted total). Cashback and referral bonuses
   are paid from the `promotions` ledger account.
5. **Cashback is taken back** if a purchase is reversed after it succeeded. It comes out of
   the refund in the same step (the customer gets the total back minus the cashback), so the
   wallet never goes negative.
6. **No promo codes or cashback rules are live by default.** Dev data adds `WELCOME10` and
   1% cashback only outside production and tests. The admin screens come in Stage 7.
7. **Low balance alert** at ₦500 (`notifications.thresholds`).
8. **Scheduled purchases** are paid with the PIN given when the schedule was created. If
   the wallet is short when one is due, it is skipped (not retried) and the customer is
   told.
9. **Account deletion** is only a request. Nothing is deleted until staff act on it in
   Stage 7, and transaction records are kept for the period the law requires.

## Notes

- **No Dojah keys were provided.** Tier 2 uses the sandbox outside production
  (`22222222222` = Ada Chioma Okafor, born 1990-01-01). In production, Tier 2 says
  "not available" until the keys are entered under Admin → Integrations (Stage 7).
- Admin screens for promo codes, cashback rules, KYC review, ticket replies and deletion
  requests are Stage 7. The dashboard promo panel becomes editable in Stage 8.
- Gas and Oil appear on the dashboard in Stage 10.
- The mockups' search bar is left out until there's something to search (Stage 8 adds
  site search).

# Stage 7 — Admin

**Status:** ✅ green · **Branch:** `stage/07-admin` → merged to `develop` · **Tag:** `v0.7.0`

Stage 7 was built in six steps (7a–7f), each committed on its own with its tests.

## What was built

### Shell and dashboard (mockup 08)

- Admin layout: sidebar (each item shown only with its permission), drawer on tablet and
  mobile, global search for users and transactions (`/admin/search`).
- `GET /admin/dashboard`: customers (and new sign-ups), transactions, revenue, profit and
  success rate for any period (Lagos days), each compared with the previous period.
  Charts for revenue (current vs previous) and sales by category, recent transactions,
  and a "needs attention" list (stuck or failed orders, refunds, adjustments, KYC reviews,
  tickets, deletion requests).
- VTpass and Paystack balances, with a warning when the VTpass float runs low.
- Staff must have two-step sign-in. Staff without it are taken to set it up first.

### Users (`/admin/users`)

- List with filters (status, KYC tier, staff, sign-up dates), sorting and CSV export.
- User detail: profile, wallet and activity, security, and tabs for transactions, wallet
  ledger, KYC and sign-ins.
- Actions: edit (names, pricing tier, KYC tier with a reason), suspend, ban, reactivate
  (all sign the user out), unlock, reset PIN, reset two-step sign-in, and a read-only
  **view as user**.
- Staff can't act on themselves. Changing another staff account needs `roles.manage`.
- **KYC review:** tier 3 queue with the documents; a rejection needs a reason, which is
  sent to the customer.
- **Deletion requests** follow the confirmed rules (see below).

### Transactions and wallets

- Transactions: filters (status, service, channel, dates, amount, needs review,
  customer), totals, CSV and Excel export. The detail page shows the VTpass request and
  response, a timeline and the ledger postings.
- Actions: requery, mark resolved, request a refund (a second person approves), and
  reveal a token or PIN for support (each reveal is logged).
- Wallets: system accounts, ledger integrity check, fundings, manual adjustments
  (maker-checker: one person requests, a different one approves), a ledger explorer and a
  wallet reconciliation report.

### Promotions, support and notifications

- **Promotions:** promo codes (create, edit, pause, delete if never used, who used them;
  the value is locked once a code is used), cashback rules, and referral programme
  settings with stats.
- **Support inbox:** queues, SLA timers per priority, assignment, status and priority,
  staff replies with attachments, and canned replies.
- **Notifications:** broadcasts to customer segments, sent now or at a set time (the
  scheduler sends them in batches and resumes after a restart), template previews, and an
  email/SMS delivery log with masked addresses.

### Reports (`/admin/reports`)

- Sales (by day, week or month, and by service), profit (with promo and cashback costs),
  top customers, failed transactions, wallet funding (card vs bank transfer) and
  referrals. Periods longer than 62 days are grouped by week.
- Download as **CSV, Excel or PDF**. The PDF writer has no dependencies (A4 landscape,
  repeated table headers, page numbers). Every download is audit-logged.

### Settings (`/admin/settings`)

- **General:** site details, limits, funding fees, security, sessions and platform
  switches, each with its own form and validation. Amounts are entered in naira and stored
  in kobo. Currency (NGN) and time zone (Lagos) are fixed.
- **Money rules need a written reason**, kept in the audit log with the before and after
  values.
- New settings that now take effect:
  - **Maintenance mode:** customers can't buy or fund (503 with the message); sign-in,
    account pages and admin keep working, and staff are not blocked.
  - **Minimum app version:** older iOS/Android apps get 426 "update required".
  - **Feature switches:** scheduled purchases and promo codes can be turned off.
  - **Sessions:** "remember me" length, other sessions, and a staff idle sign-out.
- **Integrations:** Paystack, VTpass, Flutterwave, Monnify, Termii (SMS), SMTP (email),
  Dojah (identity checks), Apple push (APNs), Cloudflare Turnstile and live chat. Keys are
  encrypted (AES-256-GCM) and only ever shown masked (`sk_test_****mock`). Each has a
  **Test** button. Email, SMS and captcha now use the keys saved here, falling back to
  `.env`.
- **Roles & staff:** edit what each built-in role can do, create custom roles, give or
  remove staff access by email. Only a Super Admin can grant or remove Super Admin, and the
  last Super Admin can't be removed. Removing someone's staff roles signs them out.

### Audit & system (`/admin/system`)

- **Audit log:** search, filters (entity, person, system only, dates), a detail view
  showing what changed (before vs after) and CSV export. Entries can't be edited or
  deleted.
- **System health:** database latency and version, pending migrations, disk, messages in
  the last 24 hours, provider status, and each background job's last run and failures,
  with **Run now**.

### Every admin action is audit-logged

This is now checked automatically, not just by convention:

- `audit()` marks the request. A middleware (`middleware/auditCoverage.js`) checks, when
  each admin write finishes, that it was marked. In production a miss is logged as a
  warning; in tests it fails the test file.
- The integration suite also fails if any admin write route is never exercised, so the
  check covers all 55 of them. The only exemption is the broadcast preview, which changes
  nothing.
- This found four routes that weren't audited, now fixed: the VTpass connection test,
  the catalogue import preview, the transactions file upload and the balance snapshot.

## Results

| Check                                      | Result                                             |
| ------------------------------------------ | -------------------------------------------------- |
| Lint (`eslint --max-warnings=0`), Prettier | ✅                                                 |
| Unit (shared / api / web)                  | ✅ 24 / 59 / 31                                    |
| Integration (MySQL `nine_test`)            | ✅ 130, plus the audit checks above                |
| E2E (Playwright, 1440 / 768 / 390)         | ✅ 178 passed, 5 skipped (viewport-specific tests) |
| Production bundle has no dev pages         | ✅                                                 |

New e2e suite `tests/e2e/admin.spec.js`, at all three viewports:

- Every admin page (17 screens) loads, has no horizontal scroll and has no serious or
  critical axe issues (WCAG 2.1 AA).
- Suspend a customer, change a money rule (Save stays disabled until a reason is given),
  save an integration key (shown masked only), create and delete a role, then find each
  action in the audit log filtered to that staff member. The setting change shows its
  reason and new value, and the secret is in no audit entry.
- Reports: group by week, switch report, download a CSV.
- Support staff can't open settings, reports or the audit log, and don't see them in the
  menu.

Problems the new tests found and fixed:

- The jobs table's "Run now" buttons had accessible names that didn't include their
  visible text (axe, serious).
- The staff table overflowed at 768 px.
- A settings card lost its "Saved." message because it was rebuilt after saving.

## Screenshots

`docs/screenshots/stage-07-admin/` at 1440, 768 and 390 wide (`scripts/shots-stage-07.mjs`):

- `dashboard`, `users`, `user-detail`, `kyc-review`
- `transactions`, `refund-queue`, `wallets`, `vtpass`, `catalogue`
- `reports-sales`, `reports-funding`
- `promotions`, `support`, `notifications`
- `settings` (limits), `integrations`, `roles`
- `audit-log`, `system-health`

## ⚠️ Please confirm

Each item is a setting or a single constant, so changing it is small.

**Money**

1. **Money rules need a written reason** (5+ characters): KYC tier limits, purchase
   limits, funding limits, who pays gateway fees, and funding fees. Other settings save
   without one.
2. **Ceilings on promotions:** a cashback rule can give at most **50%**, and a referral
   bonus can be at most **₦10,000**. Funding fees are capped at 10%.
3. **Flutterwave and Monnify keys are stored and tested only.** Checkout and transfer
   accounts still go through Paystack. Switching gateways is later work; tell me if you
   want it.
4. **Promo codes:** a code can only be deleted if it was never used (otherwise pause it),
   and its value can't be changed after first use.

**Customers and messaging**

5. **Broadcasts:** "Offer" broadcasts respect each customer's Offers-and-news preference
   (off by default). "Service" notices (outages, policy changes) go to everyone in the
   segment. In-app delivery is always on; email and SMS are chosen per broadcast.
6. **Support reply targets (SLA):** high priority 2 hours, normal 8, low 24
   (`support.sla`).

**Access and security**

7. **Sessions:** "remember me" lasts **30 days**, other sessions **24 hours**, and staff are
   signed out after **30 minutes** without activity (allowed range 20–720).
8. **Maintenance mode** blocks customer purchases and funding. Sign-in, account pages,
   admin and the health check keep working, and staff aren't blocked so they can test.
9. **Deletion rules (confirmed earlier, now built):** the wallet must be ₦0; personal
   details are anonymised and schedules cancelled; transactions, ledger, KYC records and
   tickets are kept under an anonymous account (five years assumed); staff accounts must
   lose their roles first; staff can decline with a reason.

## Notes

- **Tablet layout:** at 768 px the admin uses the drawer menu and shows tables as cards.
- **Not yet built:** the content editor (banners, pages, FAQs) is Stage 8; live chat is
  Stage 9; gas & oil orders are Stage 10. Their permissions and settings already exist.
- **Throwaway test data:** e2e runs leave throwaway staff accounts in the test database.
  The screenshot script removes their staff roles before taking pictures. Production never
  has demo data.

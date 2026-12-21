# Stage 5 — VTpass core

**Status:** ✅ green · **Branch:** `stage/05-vtpass` → merged to `develop` · **Tag:** `v0.5.0`

## What was built

### Data (migration `20261222000001_catalogue_orders`)

- **Catalogue:** `service_categories`, `services`, `service_variations`, `service_fields`.
- **Pricing:** `pricing_rules`, `price_changes`.
- **Orders:** `transactions`, `transaction_events`, `beneficiaries`.
- **VTpass mirror and reconciliation:** `vtpass_import_runs`, `vtpass_transactions`,
  `reconciliation_items`, `vtpass_balance_snapshots`.
- **Jobs:** `job_runs`.
- **Other changes:**
  - `users.tier` (customer / agent / reseller).
  - Ledger type `settlement`.
  - Gateway `vtpass` for stored webhooks.

All money is `BIGINT` kobo. Tokens and exam PINs from VTpass are stored **encrypted**
(AES-256-GCM, `secrets_enc`). They are decrypted only for the owner's receipt and are never
logged.

### VTpass client (`apps/api/src/vtpass/`)

- Follows the live VTpass docs:
  - GET requests send `api-key` + `public-key`; POST requests send `api-key` + `secret-key`.
  - Base URL presets: sandbox, live, live api-service, or custom.
  - `request_id` = Lagos time `YYYYMMDDHHmm` + 12 random characters.
  - Calls time out (`VTPASS_TIMEOUT_MS`, default 45 s).
- `classify()` maps every response to one outcome: successful / failed / reversed / pending
  / unknown-request:
  - `000` uses the transaction status.
  - `040` is a reversal.
  - `099`, `089`, `083`, `014`, a timeout, an HTML page or a dropped connection are
    **pending**, never failed.
  - `015` on requery means VTpass never got the request.
- `extractReceipt()` pulls out the token, bonus token, units, customer name, address, exam
  cards and commission. `verifyInfo()` handles meter, smartcard and profile lookups (minimum
  amount, renewal amount, current bouquet).
- Keys can be entered in the admin panel (encrypted, masked like `****0003`) or set as
  `VTPASS_*` in `.env`.

### Catalogue (`apps/api/src/catalogue/`)

- **Import with a diff:**
  - Admins see the changes before anything is written: new or changed services, plans no
    longer listed, and price changes.
  - Services VTpass stops listing are **hidden, never deleted**.
  - Logos are cached locally (`storage/media`).
- **Data-driven forms:** each VTpass category has a field template:
  - airtime: phone + amount;
  - data: phone + plan;
  - electricity: meter type + meter + amount + phone, with meter verification;
  - TV: smartcard + renew/change + bouquet + phone;
  - education: product + quantity.
  - A new VTpass service in a known category works with **no new UI code**.
  - Insurance needs extra fields, so it stays off until configured.
- **Auto-sync:** the in-process scheduler re-imports daily (setting `vtpass.sync`). It also
  runs on a VTpass `variations-update` webhook.

### Pricing engine (`catalogue/pricing.js`, pure functions)

- Rule kinds: markup, discount, fee. Value types: percent or flat.
- The most specific rule wins: plan → service → category → all. A rule for a tier
  (customer / agent / reseller) beats an all-tiers rule.
- Rules can have start/end dates and a cap.
- A per-plan **price override** beats all rules.
- The quote shown in the Review panel and the amount charged come from the same function.

### Purchases (`apps/api/src/orders/purchase.js`)

1. Validate:
   - normalise phone numbers;
   - check field patterns;
   - for TV renew, the amount = the `Renewal_Amount` from verification;
   - minimum = the service minimum, ₦1 and the meter's own minimum;
   - maximum per purchase.
2. Check the PIN (lockout from Stage 3).
3. In **one DB transaction**:
   - create the order;
   - debit the wallet into a _sales pending_ clearing account (journal `purchase`);
   - log an event.
4. Call VTpass **outside** the transaction.
5. Apply the outcome under a row lock (`FOR UPDATE`), so it settles **exactly once** however
   many requeries, webhooks or admin actions race:
   - **successful** → journal `settlement`: pending −total, VTpass +cost, revenue
     +(total − cost). Cost, commission and profit are stored on the order.
   - **failed** → journal `refund`: pending −total, wallet +total. This is the
     **auto-refund**.
   - **reversed after success** → journal `reversal`: VTpass −cost, revenue −margin, wallet
     +total.
   - **pending** → requery with backoff (30 s, 2 m, 5 m, 15 m, 1 h). After 24 h it is flagged
     for review.
6. Send a receipt email; SMS carries the token.

Other behaviour:

- `Idempotency-Key` makes a double-tapped Pay button charge once.
- **Webhooks are not trusted.** VTpass doesn't sign them, so a `transaction-update` only
  triggers a requery, and the requery decides. We still reply `{"response":"success"}` as
  VTpass requires.

### Transaction import and reconciliation (`apps/api/src/vtpass/reconcile.js`)

VTpass documents no "list transactions" API, so history comes from two places:

- **File import:**
  - The VTpass dashboard export, as CSV or XLSX, up to 20,000 rows.
  - Column headers are auto-mapped; the admin can correct the mapping.
  - Preview shows invalid rows.
  - Rows are deduplicated by transaction ID or request ID, so re-uploading a file is safe.
- **Requery import:**
  - Our recent orders and/or request IDs pasted by the admin.
  - Our own pending orders settle through the normal path.
- Matching uses the request ID first, then beneficiary + amount within ±10 min.
- Reconciliation has four tabs:
  - **Status mismatch**;
  - **Missing on VTpass** (our called orders with no VTpass record after 30 min);
  - **VTpass only**;
  - **Matched**.
- Actions:
  - **requery**;
  - **resolve** (with a note);
  - **request refund** (note required). This is **maker-checker** (v0.5.1): the request
    moves no money. It waits in the **Refund approvals** tab until a _different_ staff
    member with `refunds.approve` approves it (then it goes through the same exactly-once
    outcome path) or rejects it with a reason. One pending request per order;
    approving your own request is refused (`MAKER_CHECKER`), and a second decision gets
    `ALREADY_DECIDED`;
  - **attach** to a customer (by email or account ID; reporting only, **never moves money**).
- Every action is in the audit log. **Imported history never changes wallets.**

### Overview

- VTpass balance, with a 15-minute snapshot and a 7-day trend.
- Spend, sales and profit for today, 7 days and 30 days.
- Total commission.
- **Float coverage** = VTpass balance ÷ all customer wallet balances, with a warning below the
  ratio set in `vtpass.float`.

### Jobs

- New jobs: `requery-transactions`, `vtpass-balance` and `catalogue-sync`.
- They run in-process (setting `SCHEDULER=on`) with a MySQL `GET_LOCK`, so several Node
  processes never run the same job twice. Every run is recorded in `job_runs`.
- They can also run from hPanel Cron Jobs, like Stage 4:

```bash
curl -fsS -X POST -H "X-Cron-Secret: $CRON_SECRET" https://YOURDOMAIN/internal/cron/requery-transactions
```

### Web

**Customer**

- `/app/services`: category grid.
- `/app/buy/:category`:
  - network tiles (or a provider dropdown for electricity);
  - fields rendered from the catalogue;
  - amount chips plus Other;
  - meter/card verification that shows the customer name and address;
  - saved beneficiaries;
  - a live **Review & Confirm** panel with the wallet balance (shows "Fund wallet" when the
    balance is too low);
  - a **PIN modal** with an idempotency key per attempt.
  - Switching network keeps what the customer typed.
- `/app/transactions/:reference`:
  - success, processing or failed (with "Refunded to your wallet");
  - the **electricity token** in large grouped digits, with copy;
  - exam PINs;
  - "Check status" while pending;
  - **PDF receipt** download;
  - Buy again.
- `/app/transactions`: filter by status or service, search, paging; becomes cards on mobile.
- Nav: Pay bills and Transactions. Security moved into the account menu.

**Admin**

- `/admin/vtpass`: overview balance card and float coverage.
- **Catalogue & pricing:**
  - import diff modal;
  - on-sale switches;
  - plan table with cost, selling price and override;
  - pricing rules.
- **Imports:**
  - balance;
  - requery import;
  - CSV/XLSX upload with column mapping and preview;
  - history.
- **Reconciliation:** the four tabs with row actions.
- **Connection:**
  - environment;
  - masked keys;
  - Test connection (balance, categories and latency);
  - the webhook URL to paste into VTpass.

### Testing without the real VTpass

`apps/api/tests/mocks/vtpass.js` follows the **sandbox rules**:

- These succeed: `08011111111`, meter `1111111111111`, postpaid `1010101010101`, smartcard
  `1212121212`.
- `201000000000` stays pending; `500000000000` returns an HTML error; `400000000000` drops the
  connection; `300000000000` times out.
- Any other number fails.

It also has realistic commissions, verify responses, tokens and exam cards. It provides test
controls to settle, reverse, change prices, add or remove services, and send webhooks.

Integration tests and the e2e server (`:4196`) use it. **No test calls VTpass.**

## Results

| Check                         | Result                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint (`--max-warnings=0`)     | ✅                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Unit — shared / api / web     | ✅ 24 / 43 / 31 (26 new: request IDs, response classification, kobo conversion, receipt and verify parsing, pricing engine, CSV parser)                                                                                                                                                                                                                                                                                          |
| Integration (MySQL 8.4)       | ✅ 88 (24 new: catalogue import, diff and sync; airtime, data with markup, electricity token, TV renew/change, WAEC PINs; failure refunds, pending → requery, dropped connection and timeout, unknown request, 6 concurrent requeries settle once, webhook reversal, forged webhook ignored, cron; masked keys, test connection, overview, CSV import + dedupe + four tabs + actions, requery import, toggles, overrides, audit) |
| E2E (Playwright, 3 viewports) | ✅ 148 passed (24 new). The full suite passed twice in a row (296/296). New: buy airtime (wrong then right PIN), electricity with token and PDF, data plan, TV renew, failed → refunded, insufficient balance, admin overview and connection, catalogue import/toggle/override, CSV import → reconciliation → attach, axe checks, no sideways scroll                                                                             |
| `npm audit --omit=dev`        | 0 vulnerabilities                                                                                                                                                                                                                                                                                                                                                                                                                |

Fixes found along the way:

- Switching network remounted the buy form and lost the typed number. Fixed, with a
  regression test.
- Screen-reader-only labels inside scrolling tables made the mobile admin page scroll
  sideways. Fixed by making each scroll area the labels' containing block.
- The token wrapped mid-group on phones.
- The Glo brand colour failed contrast.
- A Stage 2 skip-link test was timing-sensitive.

## Screenshots

`docs/screenshots/stage-05-vtpass/`, each at 1440 / 768 / 390:

- Customer:
  - `services`
  - `buy-airtime`, `pin-modal`, `receipt-airtime`
  - `buy-electricity-verified`, `receipt-electricity-token`
  - `buy-data`, `buy-tv-renew`
  - `receipt-failed-refunded`, `transactions`
- Admin:
  - `admin-overview`, `admin-connection`
  - `admin-catalogue`, `admin-catalogue-import-diff`
  - `admin-import-preview`, `admin-reconciliation`
  - `admin-refund-request`, `admin-refund-approvals`, `admin-refund-approve` (v0.5.1)

## ⚠️ Money rules: please confirm

These are **placeholders**. All of them are admin settings or rules:

1. **No markup, fee or discount by default.** Customers pay the VTpass face price; your
   margin is VTpass's commission (in the mock: airtime/data ~3%, TV 1.5%, electricity
   0.8%). Add pricing rules if you want a margin on top or a service fee.
2. **Maximum per purchase:** ₦500,000 (`purchases.limits`). There is no daily cap yet.
3. **Auto-refund:** a definite VTpass failure refunds the wallet **immediately**. An
   unclear result (timeout, pending, an error page) is **never** refunded automatically; it
   is requeried for 24 h, then flagged for review.
4. **Reconciliation refunds need a second approver** (confirmed; done in v0.5.1). Staff with
   `transactions.manage` request; a different staff member with the new
   `refunds.approve` permission approves. By default `refunds.approve` is held by
   **Super Admin and Finance only**, not Admin (same as `wallet.credit.approve`).
   Requests, approvals and rejections are each audit-logged
   (`reconciliation.refund_request` / `_approve` / `_reject`).
5. **Float warning** below 1.2× customer wallet balances (`vtpass.float`).
6. **Catalogue sync is daily and automatic.** VTpass price changes on fixed-price plans pass
   straight through to customers unless a plan has an override. New VTpass services are
   added **switched off** during sync, and switched on by an admin.
7. **TV renewals** charge VTpass's `Renewal_Amount` for the card. A bouquet change charges
   the selected bouquet's price.

## v0.5.1: refund approval (maker-checker)

- Migration `20261223000001_refund_requests`: `refund_requests` table. A unique
  `pending_key` (the order ID while pending, cleared on decision) makes "one pending
  request per order" hold in the database, not only in code.
- API: `POST /admin/vtpass/reconciliation/action` with `kind: refund` now returns
  `201 { refundRequest }`. New `GET /admin/vtpass/refund-requests?status=`,
  `POST …/:id/approve` and `POST …/:id/reject` (a reason is required to reject).
  The decision locks the request row `FOR UPDATE`, so two approvers can't both act.
- If the order settled on its own while the request waited (e.g. VTpass later reported a
  failure and it auto-refunded), approving records the decision but moves no money again.
- Tests: the integration test now covers request → no money moved → duplicate request
  refused → own approval refused → Admin role refused → second Finance approves →
  reversed and credited once → double approve refused → reject needs a reason and moves no
  money → a new request allowed after a decision. A new e2e test runs the two-person flow
  in the browser at all three viewports. Integration 88 ✅, unit 24/43/31 ✅,
  e2e 151 ✅.

## Notes

- **No VTpass keys were provided.** Everything was built and tested against the sandbox-rule
  mock. To go live:
  1. Enter the sandbox keys under Admin → VTpass → Connection and click **Test connection**.
  2. Import the catalogue.
  3. Do a test purchase with `08011111111`.
  4. Switch to live keys.
  5. Set the VTpass webhook URL to `https://YOURDOMAIN/api/v1/webhooks/vtpass`.
- VTpass's API has no transaction-list endpoint, so "API import" is the requery import.
  Download the export from the VTpass dashboard for full history.
- The customer dashboard home (mockup 04), notifications and the full admin console come in
  Stages 6–7. Admin user search (to replace typing an email when attaching) is in Stage 7.

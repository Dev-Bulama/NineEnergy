# Stage 4 — Wallet & payments

**Status:** ✅ green · **Branch:** `stage/04-wallet` → merged to `develop` · **Tag:** `v0.4.0`

## What was built

### Data (migration `20261221000001_wallet`)

`ledger_accounts`, `wallets`, `ledger_transactions`, `ledger_entries`, `wallet_fundings`,
`virtual_accounts`, `payment_gateway_events`, `manual_adjustments`, `integrations`,
`idempotency_keys`. All money columns are `BIGINT` kobo.

### Double-entry ledger (`apps/api/src/wallet/ledger.js`)

- Every money movement is one **journal** whose signed lines sum to zero. Each wallet has a
  ledger account. System accounts: `gateway:paystack`, `fee_income`, `manual_adjustments`,
  `provider:vtpass`, `promotions`.
- One journal per `(source_type, source_id, type)`, enforced by a unique index. Webhook
  retries, callback verifies and the reconcile job can race safely, and money moves once.
- Wallet rows are locked `FOR UPDATE` in id order. The cached balance and each entry's
  `balance_after` are written in the same transaction. Overdraft → `409 INSUFFICIENT_FUNDS`;
  frozen wallet → `423 WALLET_FROZEN`.
- **Append-only:** MySQL triggers reject `UPDATE`/`DELETE` on `ledger_entries` and
  `ledger_transactions`. Corrections are new reversing journals.
- **Integrity check** (`checkLedgerIntegrity`): every journal balances, and every wallet's
  cached balance equals the sum of its entries. It runs daily through cron, and on demand at
  `GET /admin/wallet/integrity`.

### Funding with Paystack

| Flow           | Implementation                                                                                                                                                                                                                                                                                                                          |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Checkout       | `POST /wallet/fund` (optional `Idempotency-Key`; the same key returns the same funding, a different amount → `409`) → Paystack `transaction/initialize` → redirect → `/app/wallet/callback` verifies                                                                                                                                    |
| Webhook        | `POST /api/v1/webhooks/paystack`, raw body, **HMAC-SHA512 verified**, outside CSRF. Every delivery is stored. Replays of an authentic body are de-duplicated. Bad signatures → `401` and stored, with no dedupe key, so a forged copy can't block the real delivery. IP allowlist in production (setting `payments.webhookIpAllowlist`) |
| Settlement     | Locks the funding row. Amount or currency mismatch → status **`review`** (never credited automatically). Journal: gateway −gross, wallet +amount, fee income +fee. "Wallet funded" email                                                                                                                                                |
| Missed webhook | Callback page verifies with Paystack. The `reconcile-fundings` cron re-verifies pending fundings after 10 min and abandons them after 24 h                                                                                                                                                                                              |
| Bank transfer  | Dedicated virtual account per user (Paystack customer + `dedicated_account`, preferred bank setting). `charge.success` on `dedicated_nuban` credits the amount minus the transfer fee, idempotent per Paystack transaction id                                                                                                           |

Fees are computed by the shared `packages/shared/src/fees.js`. The server is authoritative;
the UI uses the same function to show the breakdown before payment.

### Manual adjustments (maker-checker)

`POST /admin/wallet-adjustments` (needs `wallet.adjust`). A **different** staff member
approves or rejects it (`MAKER_CHECKER` 403 if it's the same person). Approval posts the
journal; a debit larger than the balance fails. Every step is audit-logged. The admin UI for
this arrives in Stage 7; the API and tests are in place now.

### Integrations store

`integrations` table: Paystack keys entered by an admin are **AES-256-GCM encrypted at rest**
and returned masked (`sk_test_****mock`). A blank secret keeps the stored one. Without a DB
row, the `.env` values are used. `GET/PUT /admin/integrations/paystack` needs
`settings.integrations`.

### Statements and history

- `GET /wallet/history` with type and date filters and pagination.
- `GET /wallet/statement?from&to&format=csv|pdf`:
  - Lagos calendar days, up to one year.
  - Opening/closing balance and totals.
  - The CSV has a UTF-8 BOM and a formula-injection guard.
  - The PDF is built with pdfkit and uses "NGN" because the font has no ₦ glyph.

### Cron (hPanel "Cron Jobs")

`POST /internal/cron/:job` with the header `X-Cron-Secret: $CRON_SECRET`. The jobs are
`ledger-integrity` and `reconcile-fundings`. Example hPanel command:

```bash
curl -fsS -X POST -H "X-Cron-Secret: $CRON_SECRET" https://YOURDOMAIN/internal/cron/reconcile-fundings
```

`CRON_SECRET` is now required in production (at least 32 characters, like the other secrets).

### Web

- `/app/wallet`:
  - Balance card with hide/show, remembered per device.
  - **Fund wallet** modal: amount chips plus Other, min/max validation, a live fee breakdown,
    and Pay → Paystack.
  - Bank-transfer tab, and a dedicated account card with copy and a fee note.
  - History table with a filter and paging; it becomes cards on mobile.
  - Statement export as PDF or CSV.
- `/app/wallet/callback`: verifies (retrying while pending) and shows success, review,
  still-waiting or not-completed.
- Wallet nav item; a dashboard card links to the wallet.
- Accessibility fixes found by axe:
  - On mobile, icon-only nav links now have a screen-reader name.
  - The account button's name now includes its visible text.
- The DataTable mobile card no longer overflows with rich cells.

### Testing without the real gateway

`apps/api/tests/mocks/paystack.js` is a mock Paystack server. It provides initialize,
verify, customers, dedicated accounts and a **hosted checkout page**. That page signs and
sends the webhook, then redirects to the callback, like the real one. Integration tests and
the e2e server (`scripts/e2e-server.mjs`, mock on `:4199`) both use it. **No test calls
Paystack.**

## Results

| Check                         | Result                                                                                                                                                                                                                                                                                              |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint (`--max-warnings=0`)     | ✅                                                                                                                                                                                                                                                                                                  |
| Unit — shared / api / web     | ✅ 24 / 17 / 31                                                                                                                                                                                                                                                                                     |
| Integration (MySQL 8.4)       | ✅ 64 (14 new: ledger balance, idempotency, overdraft, frozen, 20 concurrent postings, append-only triggers, tamper detection, checkout, webhook signature, replay, retries, mismatch → review, verify, reconcile, IDOR, fee bearer, virtual account, CSV/PDF, maker-checker, masking, cron secret) |
| E2E (Playwright, 3 viewports) | ✅ 124 passed, 5 skipped (desktop-only CMS test). New: fund by card through checkout + webhook, cancel, virtual account, hide balance, statement downloads, axe                                                                                                                                     |
| `npm audit --omit=dev`        | 0 vulnerabilities                                                                                                                                                                                                                                                                                   |

## Screenshots

`docs/screenshots/stage-04-wallet/`, each at 1440 / 768 / 390:

- `wallet-empty`, `wallet-funded`, `wallet-hidden`
- `fund-modal`, `fund-modal-validation`, `fund-modal-transfer`
- `mock-checkout`
- `callback-success`, `callback-cancelled`

## ⚠️ Money rules: please confirm

These are **placeholders**. All of them are settings an admin can change, and nothing goes
live until you confirm them:

1. **Who pays the gateway fee:** `wallet.feeBearer = customer`. The customer pays Paystack's
   fee on top, so ₦1,000 costs ₦1,015.23 and the wallet gets exactly ₦1,000. Set it to
   `platform` to absorb the fee.
2. **Card fee rule:** Paystack's local pricing, 1.5% + ₦100 from ₦2,500, capped at ₦2,000.
3. **Bank-transfer fee:** 1%, capped at ₦300, **deducted** from the amount received.
4. **Limits:** ₦100 minimum and ₦500,000 maximum per funding. There is no daily cap yet.
5. **Withdrawals to bank are not implemented.** The wallet is spend-only. Tell me if you want
   payouts; they need KYC and Paystack Transfers.
6. A payment whose amount doesn't match goes to **review** and is not credited. Resolving it
   needs a manual adjustment, approved by a second staff member.

## Notes

- Paystack keys: set `PAYSTACK_SECRET_KEY`/`PAYSTACK_PUBLIC_KEY` in `.env`, or in the admin
  panel later. Use test keys until go-live. Set the webhook URL in the Paystack dashboard to
  `https://YOURDOMAIN/api/v1/webhooks/paystack`.
- The append-only triggers need the MySQL user to be allowed to create triggers. On shared
  hosting without that privilege, the migration logs a warning and the ledger still works:
  the app never updates or deletes entries.

# Reseller API

The public, styled version of this reference is at `/developers` on the website
(`apps/web/src/pages/public/ApiDocs.jsx`). The code is in `apps/api/src/routes/reseller.js`
and `apps/api/src/reseller/`. Keep all three in step.

## Access

1. The customer creates and verifies an account.
2. In **Settings › Developers** they ask to become an **agent** or **reseller**. Staff approve or
   decline in **Admin › Users › Upgrade requests** (`users.write`). Approval sets the pricing tier.
3. Agents and resellers create API keys (up to 5 active) with permissions `read` and/or
   `purchase`, and an optional IP allow-list (addresses or CIDR ranges).
4. Orders are paid from the wallet at the account's tier price.

Admins can switch the whole API off, and set requests per minute per key, in
**Admin › Settings › General › Reseller API**. Staff can see a reseller's keys and webhook, and revoke
keys with a reason (audited), on the user's **API** tab.

## Authentication

`X-API-Key: nk_<12 hex>_<40 chars>` on every request. Only an HMAC of the key is stored; it is
shown once. Base URL: `https://<site>/api/v1/reseller`.

## Conventions

- Amounts are integer **kobo** (₦1 = 100).
- Times are ISO 8601, UTC.
- Errors: `{ "error": { "code", "message", "details": { "fields": { … } } } }`.

| Status / code            | Meaning                                                        |
| ------------------------ | -------------------------------------------------------------- |
| 401 `INVALID_API_KEY`    | Missing, wrong or revoked key                                  |
| 403 `IP_NOT_ALLOWED`     | Request IP not in the key's allow-list                         |
| 403 `SCOPE_REQUIRED`     | Key lacks `read` or `purchase`                                 |
| 403 `RESELLER_ONLY`      | Account is no longer an agent/reseller                         |
| 403 `API_DISABLED`       | API switched off by an admin                                   |
| 409 `INSUFFICIENT_FUNDS` | Wallet too low                                                 |
| 422 `VALIDATION_ERROR`   | See `details.fields`                                           |
| 422 `DAILY_LIMIT`        | KYC-tier daily limit reached                                   |
| 429 `RATE_LIMITED`       | Over the per-key limit (`RateLimit` headers say when to retry) |
| 503 `MAINTENANCE`        | Purchases paused                                               |

## Endpoints

| Method | Path                     | Scope    | Notes                                                           |
| ------ | ------------------------ | -------- | --------------------------------------------------------------- |
| GET    | `/balance`               | read     | `{ balance, currency: "NGN", tier }`                            |
| GET    | `/services`              | read     | Catalogue grouped by category, with the caller's prices         |
| GET    | `/services/{code}`       | read     | One service: fields, variations, prices                         |
| POST   | `/verify`                | read     | `{ service, beneficiary, variation? }` → `{ verification }`     |
| POST   | `/purchases`             | purchase | See below                                                       |
| GET    | `/purchases`             | read     | `status`, `from`, `to`, `page`, `pageSize` (≤ 100)              |
| GET    | `/purchases/{reference}` | read     | Our reference or yours; `?refresh=true` requeries an open order |

### POST /purchases

| Field              | Type                 | Notes                                                           |
| ------------------ | -------------------- | --------------------------------------------------------------- |
| `reference`        | string               | **Required.** Caller's unique ID, 6–64 of `A-Z a-z 0-9 . _ : -` |
| `service`          | string               | Service code                                                    |
| `beneficiary`      | string               | Phone, meter or smartcard                                       |
| `variation`        | string?              | Plan code                                                       |
| `amount`           | integer?             | Kobo, for open-amount services                                  |
| `phone`            | string?              | Customer phone                                                  |
| `quantity`         | integer?             | 1–10                                                            |
| `subscriptionType` | `renew` \| `change`? | TV                                                              |

No PIN: the key is the credential. A repeated `reference` returns the first order with
`200 { duplicate: true }`. A new order returns `201 { duplicate: false, transaction, balance }`.

### Transaction object

`reference`, `clientReference`, `status` (`processing` | `pending` | `successful` | `failed` |
`reversed`), `service`, `category`, `variation`, `beneficiary`, `phone`, `quantity`, `amount`,
`fee`, `discount`, `total`, `customerName`, `units`, `token`, `cards` (`[{serial, pin}]`), `codes`,
`message`, `createdAt`, `completedAt`. Failed and reversed orders are refunded automatically.

## Webhooks

One HTTPS endpoint per account (Settings › Developers). Events: `transaction.successful`,
`transaction.failed`, `transaction.reversed`, plus `ping` from **Send test**.

```json
{ "id": "evt_…", "event": "transaction.successful", "createdAt": "…", "data": { …transaction } }
```

- Header `X-Nine-Signature: t=<unix>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>`. The secret
  (`whsec_…`) is shown once and can be rotated.
- Any 2xx within 10 s counts as delivered. Otherwise the delivery is retried after 1 min, 5 min,
  30 min, 2 h, 6 h and 12 h (7 tries), then marked failed. After 50 failures in a row the
  endpoint is switched off and the owner is emailed.
- Retries run in the `webhooks-out` job (every minute). Deliveries may repeat, so dedupe on `id`.
- In production only public `https://` addresses on port 443 are accepted, and the address is
  re-checked before every delivery. Private, loopback and link-local ranges are refused.

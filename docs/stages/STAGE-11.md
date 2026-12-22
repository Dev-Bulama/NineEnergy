# Stage 11: Extras

**Tag:** `v0.11.0` · **Branch:** `stage/11-extras`

Reseller API with keys and webhooks, bulk purchase, loyalty points (off by default), an installable
web app (PWA), translation scaffolding, search-engine markup and an NDPA cookie banner.

## What's in it

### Reseller API (11a)

| Where                                    | What                                                                                                                                                 |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Settings › Developers (customers)        | Ask to become an **agent** or **reseller** (business name, monthly sales, use case); cancel while waiting                                            |
| Settings › Developers (agents/resellers) | Up to 5 **API keys** (Read / Buy permissions, optional IP allow-list, shown once); one **webhook** with signing secret, test ping, recent deliveries |
| `/developers` (public)                   | Full API reference: auth, errors, services, verify, purchases, idempotency, webhooks and signature checking                                          |
| Admin › Users › Upgrade requests         | Approve or decline (decline needs a reason); the customer is notified. Audited                                                                       |
| Admin › User › API tab                   | A reseller's keys and webhook; revoke a key with a reason. Audited                                                                                   |
| Admin › Settings › Platform              | Reseller API on/off and requests per minute per key                                                                                                  |

API under `/api/v1/reseller` with the `X-API-Key` header: balance, services, verify, purchases (your
own `reference` makes retries safe), order lookup with optional requery. Full reference in
`docs/api/reseller.md` and on `/developers`.

### Bulk purchase (11b)

Agents and resellers upload a CSV (or a template) of up to **500** airtime or data rows. Every row is
priced and checked first; bad rows show a plain reason (wrong number, unknown network, plan not
found). One PIN confirms the batch if the wallet covers it. Rows are bought one at a time in the
background, each with its own idempotency key, so a restart can't buy a row twice (a job resumes
interrupted batches). Live progress, a **Stop** button, row filters, a results CSV, and one summary
notification instead of one per row. Customers see an "ask to upgrade" page instead.

### Loyalty points (11c, **off**)

Switch: Admin › Settings › Platform › Features › **Loyalty points**. Rates under **Loyalty points**:

| Setting               | Placeholder | Meaning                                 |
| --------------------- | ----------- | --------------------------------------- |
| Points per ₦100 spent | 1           | earned on each delivered purchase       |
| Each point is worth   | ₦0.50       | wallet credit when redeemed (0.5% back) |
| Fewest points         | 200         | smallest redemption                     |

Customers get a **Rewards** page (balance, worth, history, "Add to wallet"). Redemptions post a real
ledger journal from the promotions account to the wallet (type `loyalty`), and are audited. Reversed
orders take their points back (the balance can go below zero until new points are earned). Only
customer-tier accounts earn; API and bulk orders don't.

### Installable app, translations, SEO, cookies

- **PWA:** `manifest.webmanifest` (name, icons, shortcuts to Buy electricity and Wallet) and a small
  service worker. It caches only fingerprinted build files and brand images and shows an offline
  page when there's no connection. Pages and API responses are never cached, so balances, tokens,
  security headers and admin scripts are always fresh. Both files are served `no-cache`.
- **Translations:** `lib/i18n.jsx` (`useT()`, `{name}` placeholders, plurals) and
  `locales/en.js`. Only English ships. To add a language, copy `en.js` to `locales/<code>.js`,
  translate it and add it to `LOCALES`. The cookie banner and footer already use it; other screens
  move over as languages are added.
- **SEO:** the home page carries schema.org `Organization` and `WebSite` markup with absolute URLs
  (previously relative, inside the static template). `/developers` added to the sitemap.
- **Cookie consent (NDPA):** a banner asks once. **Essential only** is the safe choice and the
  default until the visitor answers; **Accept all** allows analytics. The choice is kept 6 months in
  a `nine_consent` cookie, and **Cookie settings** in the footer reopens it. The server leaves admin
  scripts of type **analytics** and **other** out of the page (and its security policy) until the
  visitor accepts. **Chatbot** scripts load either way. Not shown in the admin panel.

### Fixes along the way

- Two older migrations could fail to roll back once newer ledger types existed. Their `down` steps
  now keep the wider list whenever any newer type is present. Only matters for rollbacks.

## Tests

- Unit: shared 26, api 74, web 38 (translations, consent cookie)
- Integration: 169 (reseller, bulk 5, loyalty 3, consent gating, structured data, PWA headers); run
  twice in a row to exercise rollback with data
- E2E: 208 passed, 11 skipped across desktop, tablet and mobile: reseller journey with a real
  webhook receiver, bulk CSV journey, cookie banner, PWA offline page, rewards
- Production bundle check: OK (no dev-only pages)

## Screenshots

`docs/screenshots/stage-11-extras/` at 1440, 768 and 390: cookie banner, API docs, Developers
(customer and agent), bulk upload/preview/done, rewards, admin upgrade requests, admin user API tab.

## Defaults to confirm

1. **Loyalty (money rule):** it stays **off** until you confirm the rates (1 point per ₦100,
   1 point = ₦0.50, minimum 200), that agents/resellers and API/bulk orders don't earn, and that
   points never expire.
2. **Cookie banner wording** and the choice that chatbots load without consent (they're support
   tools). This is legal text: please check it, or send your preferred wording.
3. **Bulk purchase:** agents and resellers only; up to 500 rows; a preview expires after 1 hour.
4. **Reseller API:** one `X-API-Key` header; amounts in kobo; 60 requests a minute per key;
   webhook retries at 1 m, 5 m, 30 m, 2 h, 6 h, 12 h, and an endpoint switched off after 50
   failures in a row; staff with `users.write` approve upgrades; the docs promise a reply "within
   two working days".
5. **Security:** API-key requests to `/api/v1/reseller/*` skip the browser CSRF check (they carry no
   session).

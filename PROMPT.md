# Build Prompt — The Nine Energy (Web + iOS + Android)

> Paste this whole file into Claude Code as your first message (or save it in the repo root as `PROMPT.md`), and upload the 9 design images in the same message.
> **Claude Code: first save the uploaded images into `design/reference/` using the exact file names in §2** (match each image to its description in the table). They are the approved UI mockups and the visual source of truth.

---

## 0. Your role and mission

You are a senior full-stack engineer and product designer. You are building **The Nine Energy** — a Nigerian utilities and bills-payment platform ("Oil • Gas • Electricity") — as a production-ready product:

1. **Web application first**: public marketing site + user dashboard + admin panel.
2. **Then the mobile app**: one codebase for **iOS and Android**.
3. Web and mobile **share one backend and one database**. Every product, price, banner, ad, announcement, wallet balance, transaction, notification and setting that exists on the web is available in the mobile app in real time. No content is hard-coded in either client.

**Required stack (do not substitute):** Node.js (LTS 20 or 22) · Express · MySQL 8 (or MariaDB 10.6+, the hPanel default). Deployment target: **Hostinger hPanel** (Node.js Web App + hPanel MySQL database).

The result must be **fully responsive, secure, tested, and ready to use with real customers and real money** once live keys are entered.

---

## 1. Non-negotiable working rules

Follow these rules at every stage. They outrank speed.

1. **Stage gates.** Work in the stages listed in §16. Do not start a stage until the previous one is green.
2. **Test before every commit.** For each stage: write/update tests → run the **whole** suite (unit + integration + end-to-end) → fix until 100% pass → only then `git commit` and `git push`. Never commit with a failing or skipped test. Never use `--no-verify`.
3. **Screenshots at every stage.** At the end of each stage, use Playwright to capture every screen built or changed in that stage at **1440×900 (desktop)**, **768×1024 (tablet)** and **390×844 (mobile)**, in the states that matter (empty, loading, filled, error, success). Save them to `docs/screenshots/stage-XX-<name>/<screen>-<width>.png`. **Open and look at each screenshot yourself**, compare it against the matching file in `design/reference/`, fix visual gaps, re-capture, then list them in the stage report. For the mobile app, capture on the Android Emulator (and iOS Simulator when a macOS machine/runner is available) using Maestro or Detox screenshot steps, at phone (1080×2400 / iPhone 15) and tablet sizes.
4. **Stage report.** Write `docs/stages/STAGE-XX.md` per stage: what was built, files touched, migrations, test results (counts + command used), screenshot list, known limits, next steps. Show me a summary of it in chat when the stage ends.
5. **Git hygiene.** Work on a `develop` branch, one feature branch per stage (`stage/03-vtpass`), Conventional Commits (`feat:`, `fix:`, `test:`…), merge to `develop` after green, tag `v0.X.0` per stage. Ask me for the remote repo URL before the first push. Never push to `main` without my approval.
6. **Secrets.** Never commit secrets. Use `.env` (git-ignored) plus `.env.example` with every key documented. Third-party keys entered through the admin panel are stored **encrypted at rest** (AES-256-GCM, key from `APP_ENCRYPTION_KEY`) and never returned to the browser in full (mask as `sk_live_****abcd`).
7. **No fake data in production.** Seeders create demo data **only** when `NODE_ENV !== 'production'`. Use VTpass **sandbox** for all automated tests; never call live VTpass or a live payment gateway from tests.
8. **Ask when blocked, decide when not.** If a decision is reversible, pick the sensible default, note it in the stage report and continue. If it involves money movement rules, legal text or deleting data, ask me.

---

## 2. Design reference (match it closely)

Files in `design/reference/` (save the images I uploaded under these names):

| File | Screen |
|---|---|
| `00-logo.jpg` | Brand logo (flame + "9" + lightning + water wave). Extract a transparent PNG + SVG-traced version for the app. |
| `01-web-landing-primary.png` | **Primary** web landing hero: woman holding phone, "Powering Your Life", service cards, trust bar, "Trusted by Millions" ribbon, 3-step "Simple. Fast. Reliable." strip |
| `02-web-landing-alt.png` | Alt landing (house + bulb + gas cylinder + fuel nozzle). Use its "Why Choose The Nine Energy?" section and make the hero image **admin-switchable** between the two styles |
| `03-mobile-landing.png` | Mobile web/app landing, 2-column service grid, floating chat bubble |
| `04-web-user-dashboard.png` | User dashboard: wallet card, KPI stats, "Our Services" cards, recent transactions table, promo banner, help/how-it-works/refer strip |
| `05-web-airtime-purchase.png` | Airtime purchase: network tiles, phone input, amount chips, live "Review & Confirm" panel |
| `06-web-electricity-purchase.png` | Electricity: 3-step stepper (Enter Details → Confirm Payment → Get Token), DisCo select, meter number, order summary with wallet balance |
| `07-mobile-home.png` | Mobile app home: wallet hero card, quick actions, services grid, promo banner, recent transactions, bottom tab bar |
| `08-web-admin-dashboard.png` | Admin dashboard: KPI cards with sparklines, sales overview bar chart, service distribution donut, recent transactions, quick actions |

### Design tokens (derive exact values from the images; these are the starting point)

```
--bg:            #0A0A0A   (page)
--surface-1:     #141414   (cards)
--surface-2:     #1C1C1C   (inputs, nested cards)
--border:        #2A2A2A
--primary:       #FFC107   (brand yellow — buttons, active nav, highlights)
--primary-hover: #FFB300
--accent-red:    #E3170A   (flame red — ribbons, swooshes, active "Home" pill on alt landing)
--accent-blue:   #1E88E5   (water wave from logo, used sparingly)
--success:       #22C55E
--danger:        #EF4444
--text:          #FFFFFF
--text-muted:    #A3A3A3
radius: cards 16px, buttons pill 999px, inputs 12px
shadow: soft yellow glow on primary CTAs; subtle inner border on cards
font: "Poppins" (headings 700/800), "Inter" (body 400/500); script accent "Kaushan Script" or "Caveat" for slogans like "Top Up. Pay Bills. Live Better." / "Stay Connected Always!"
icons: lucide (web) / lucide-react-native (mobile), yellow on dark
currency: ₦ with thousands separators, 2 decimals (₦12,500.00)
```

- Dark theme is the default and the brand. Add a light theme later only if trivial; it is not required.
- Left sidebar on desktop collapses to a hamburger drawer on tablet/mobile. Mobile app uses a bottom tab bar (Home, Transactions, Support, Settings) exactly like `07-mobile-home.png`.
- All copy, hero images, slogans and service cards on the landing page are **editable from the admin CMS** (§9.6).
- Build a small component library first (Button, Card, StatCard, ServiceTile, AmountChip, NetworkTile, Stepper, OrderSummary, DataTable, Badge, Modal, Drawer, Toast, Skeleton, EmptyState) and use it everywhere so web screens stay consistent.

---

## 3. Architecture

### 3.1 Monorepo layout (npm workspaces)

```
the-nine-energy/
├─ apps/
│  ├─ api/        Node.js + Express REST API (ESM JavaScript), serves /api/v1 and the built web SPA
│  ├─ web/        React 18 + Vite + React Router + TanStack Query + Tailwind CSS (user app, admin panel, public site)
│  └─ mobile/     React Native CLI app (bare, no Expo) for iOS + Android, React Navigation, TanStack Query
├─ packages/
│  └─ shared/     Zod schemas, TypeScript-free JS constants, API client, money/format helpers, product types
├─ design/reference/
├─ docs/ (stages/, screenshots/, api/, deployment.md, admin-guide.md)
└─ tests/e2e/     Playwright end-to-end tests
```

### 3.2 Backend

- **Express** with: `helmet`, `cors` (allow-list), `compression`, `express-rate-limit`, `cookie-parser`, `morgan` → `pino` logs, central error handler, request-ID middleware.
- **MySQL** via `mysql2` + **Knex** (migrations + seeds + query builder). No ORM that needs native binaries (avoid Prisma on hPanel).
- **Validation**: Zod schemas from `packages/shared`, used by API and both clients.
- **Auth**: short-lived JWT access token (15 min) + rotating refresh token (30 days) stored **hashed** in `refresh_tokens`. Web: tokens in httpOnly, Secure, SameSite=Lax cookies + CSRF token. Mobile: tokens in the iOS Keychain / Android Keystore via `react-native-keychain`, sent as `Authorization: Bearer`.
- **Money**: store all amounts as **integers in kobo** (`BIGINT`). Never use floats for money.
- **Jobs**: hPanel shared/cloud plans have no Redis, so build a MySQL-backed `jobs` table + an in-process worker (`node-cron`) for: VTpass requery of pending transactions, catalogue sync, scheduled/recurring purchases, notification fan-out, banner scheduling, daily reconciliation. Also expose `POST /internal/cron/:job` protected by `CRON_SECRET` so hPanel Cron Jobs can trigger them if the process restarts.
- **Real-time sync** web ↔ mobile: REST + TanStack Query with sensible `staleTime`, refetch on focus/foreground, and **Server-Sent Events** endpoint `GET /api/v1/events` (wallet updates, transaction status, new banners, notifications). Fall back to polling if SSE drops. A `content_version` value in `GET /api/v1/bootstrap` lets clients know when to refetch config, banners and catalogue.
- **File uploads** (banners, flyers, logos, KYC docs): `multer` → local `/uploads` on hPanel with sharp resizing (WebP + fallback), served with cache headers. Abstract behind a storage interface so S3/Cloudinary can be swapped in later.
- **API docs**: OpenAPI 3 spec at `docs/api/openapi.yaml`, Swagger UI at `/api/docs` (admin-only in production).
- **Versioning**: everything under `/api/v1`. Mobile sends `X-App-Version`; API can return `426` + update message when admin sets a minimum app version.

### 3.3 Web

- One Vite build with three route trees: public (`/`), user (`/app/*`), admin (`/admin/*`). Admin bundle lazy-loaded and guarded by role.
- Express serves `apps/web/dist` and falls back to `index.html` for client routes. Public marketing pages must have proper `<title>`, meta description, Open Graph tags and a sitemap (use a small prerender step or server-side meta injection for `/`, `/services/*`, `/about`, `/faqs`, `/contact`).
- PWA manifest + service worker (installable, offline shell).

### 3.4 Mobile

- **Do not use Expo** (no Expo SDK, Expo Go, EAS or Expo modules). Use **bare React Native CLI** (`npx @react-native-community/cli init`, latest stable React Native with the New Architecture enabled), TypeScript-free JavaScript to match the rest of the repo (JSDoc types are fine).
- Libraries: `@react-navigation/native` (native-stack + bottom-tabs), `react-native-keychain` (secure token storage + biometric-protected PIN), `react-native-biometrics` (Face ID / fingerprint), `@react-native-firebase/app` + `@react-native-firebase/messaging` (push on Android and iOS via FCM → APNs) with `@notifee/react-native` (foreground notifications, channels), `react-native-webview` (chatbot + payment checkout), `react-native-fast-image`, `react-native-reanimated`, `react-native-gesture-handler`, `react-native-svg` (logo + icons), `lucide-react-native`, `react-native-config` (per-environment API base URL), `react-native-bootsplash` (splash screen), `react-native-share`, `react-native-html-to-pdf` or server-generated PDFs for receipts, `@react-native-community/netinfo` (offline banner).
- Uses the same API client and Zod schemas from `packages/shared` (configure Metro `watchFolders` for the npm workspace).
- Build variants: `development`, `staging`, `production` (Android product flavors + iOS schemes/configurations), each with its own API base URL and app name suffix. Bundle/application ID `com.thenineenergy.app`. App icons and splash (black with logo) for all densities.
- Release builds with **Fastlane**: `fastlane android beta` (signed AAB → Play Console internal testing) and `fastlane ios beta` (IPA → TestFlight). iOS builds need macOS + Xcode: use a GitHub Actions `macos` runner (or Codemagic) if no Mac is available in your environment, and say so in the stage report.
- No over-the-air update service; ship JS changes through store releases. Keep a server-driven minimum-version check (§3.2) so old builds are told to update.
- Deep links: `thenineenergy://` and universal links for `https://thenineenergy.com/app/*`.

---

## 4. Database (MySQL) — core tables

Create Knex migrations for at least these (add indexes and foreign keys; `utf8mb4`; `created_at`/`updated_at` on all):

- **Identity & access**: `users`, `user_profiles`, `refresh_tokens`, `password_resets`, `email_verifications`, `phone_otps`, `user_devices` (push tokens, platform, last_seen), `login_history`, `admins` (or `users.role`), `roles`, `permissions`, `role_permissions`, `transaction_pins` (hashed), `kyc_submissions`.
- **Wallet & money**: `wallets` (one per user, balance cache), `ledger_entries` (**double-entry**, immutable; balance = sum of entries; every credit/debit references a source), `wallet_fundings`, `virtual_accounts`, `withdrawal_requests` (if enabled), `refunds`, `payment_gateway_events` (raw webhooks, idempotency).
- **Catalogue**: `providers` (vtpass, manual), `service_categories`, `services` (serviceID, name, image, category, provider, is_active, sort), `service_variations` (variation_code, name, cost price, selling price, fixed_price flag, is_active), `service_fields` (dynamic form fields per service e.g. meter type, smartcard, quantity, extra-fields), `pricing_rules` (markup/discount: flat or %, per service/variation/user tier, date range), `user_tiers` (customer, agent, reseller).
- **Orders**: `transactions` (reference, request_id, user, service, variation, beneficiary, amount, fee, discount, cost, profit, status: `initiated|pending|processing|successful|failed|reversed`, provider_response JSON, token/pins encrypted, channel: web/ios/android/api), `transaction_events` (status history), `beneficiaries` (saved meters, phones, smartcards), `scheduled_purchases`.
- **Physical deliveries (gas & oil)**: `fulfilment_orders`, `fulfilment_items`, `delivery_zones`, `vendors`, `riders`, `delivery_slots`, `order_tracking_events`.
- **Growth**: `referrals`, `referral_rewards`, `promo_codes`, `promo_redemptions`, `cashback_rules`, `loyalty_points`.
- **Content**: `banners` (type: `popup|hero|inline|marquee|announcement`, image, title, body, CTA text, CTA link/deep link, placement, audience, platforms, start_at, end_at, priority, frequency cap, status), `banner_impressions`, `banner_clicks`, `cms_pages`, `cms_blocks` (landing hero, slogans, why-choose, steps, testimonials), `faqs`, `blog_posts` (optional).
- **Support & comms**: `support_tickets`, `ticket_messages`, `notifications`, `notification_templates` (email/SMS/push/in-app with variables), `broadcasts`.
- **VTpass mirror**: `vtpass_transactions`, `vtpass_balance_snapshots`, `vtpass_import_runs` (source, counts, errors, file name, admin), `reconciliation_items`.
- **Platform**: `settings` (key/value JSON, encrypted flag), `integrations` (vtpass, paystack, flutterwave, monnify, termii, smtp, chatbot — config encrypted), `audit_logs` (who, what, before/after, IP), `api_keys` (for resellers), `webhooks_out`, `jobs`, `app_versions`, `maintenance_windows`.

---

## 5. VTpass integration (the heart of the product)

Read the official docs at **https://vtpass.com/documentation/** before writing this module and treat them as the source of truth. Reference notes:

- **Base URLs**: sandbox `https://sandbox.vtpass.com/api/`; live `https://vtpass.com/api/` (some newer docs show `https://api-service.vtpass.com/api/` — make the base URL an admin setting with both presets).
- **Auth (API keys)**: GET requests send headers `api-key` + `public-key`; POST requests send `api-key` + `secret-key`. Support legacy Basic Auth (email/password) as a fallback option in admin settings.
- **Endpoints to wrap**: `GET service-categories`, `GET services?identifier=<category>`, `GET service-variations?serviceID=<id>`, `GET extra-fields?serviceID=<id>`, `GET options?serviceID=<id>&name=<field>`, `POST merchant-verify` (meter / smartcard / profile verification), `POST pay`, `POST requery`, balance endpoint.
- **request_id**: must follow VTpass's format — Africa/Lagos date-time `YYYYMMDDHHmm` + unique suffix, ≥12 chars. Generate it once per order and reuse it on requery.
- Capture `purchased_code`, `token`, `units`, `cards/pins`, `customerName`, `address` etc. from responses and show them on receipts.

### 5.1 Admin: Connect & configure VTpass

Admin → **Integrations → VTpass**:
- Fields: environment (Sandbox/Live), base URL, API key, public key, secret key, (optional) Basic Auth username/password, webhook URL display, callback secret.
- **Test connection** button → calls balance + service-categories; shows VTpass wallet balance and status.
- Low-balance alert threshold (email/SMS/in-app to admins).
- Toggle: auto-refund failed transactions (default ON).
- **VTpass account overview card** (also on the admin dashboard): current VTpass wallet balance from `GET balance` (sandbox `https://sandbox.vtpass.com/api/balance`, live `https://api-service.vtpass.com/api/balance`), last refreshed time, refresh button, balance trend chart from `vtpass_balance_snapshots` (job records a snapshot every 15 min and after every purchase), total spent at VTpass today / this week / this month, total commission earned from VTpass responses, and **float coverage** = VTpass balance ÷ sum of all user wallet balances (warn when below a set ratio, because users could try to spend more than VTpass holds).

### 5.2 Admin: Import all products

Admin → **Catalogue → Import from VTpass**:
1. Fetch all categories → all services per category → all variations per service → extra fields/options where they exist.
2. Show a preview diff: **New / Changed price / Removed / Unchanged**, with checkboxes per row and "select all".
3. On import, upsert into `service_categories`, `services`, `service_variations`, `service_fields`, keep VTpass cost price, apply the default pricing rule to compute selling price, set `is_active` per admin choice, store service images (download + cache locally).
4. **Imported products immediately appear** in the web user app and the mobile app (catalogue endpoint is fully data-driven; bump `content_version`).
5. **Auto-sync** job (admin chooses: off / daily / every 6 h): updates prices and availability, never overwrites admin's custom selling price or display name, logs changes, and notifies admins of price changes above a threshold.
6. Admin can also: rename services, reorder, change icons, set featured services for the home grid, hide services, set min/max amounts, set per-variation selling price, and assign services to the landing page cards.

### 5.2b Admin: Import VTpass transactions, balance and history ("Import everything")

Admin → **Integrations → VTpass → Import data** runs one wizard that imports, with a progress bar and a final summary:
1. **Products** (as §5.2).
2. **Balance**: current VTpass wallet balance → snapshot row.
3. **Transactions**: VTpass's public API documents per-transaction `requery`, not a "list all transactions" endpoint, so support all three sources and say which were used:
   - **a. API**: before coding, check the current VTpass docs and dashboard for any transaction-history / statement / webhook-log endpoint. If one exists, page through it by date range and import everything.
   - **b. File import**: upload the **CSV/Excel transaction export from the VTpass merchant dashboard**. Map columns automatically (with a manual column-mapping screen as fallback), preview the first 50 rows, validate, then import. Accept repeated uploads safely (dedupe on VTpass `transactionId` / `request_id`).
   - **c. Requery**: for every `request_id` our platform ever sent (and any list of request_ids the admin pastes), call `requery` and store the latest status/response.
   - Store imported rows in `vtpass_transactions` (provider ref, request_id, serviceID, product, beneficiary/unique element, amount, commission, total charged, status, VTpass date, raw JSON, source: api|file|requery, imported_at).
4. **Matching & reconciliation**: auto-match each VTpass transaction to our `transactions` by request_id (fallback: amount + beneficiary + time window). Show four tabs: **Matched**, **On VTpass but not on our platform** (e.g. bought directly on VTpass, or our record missing), **On our platform but not on VTpass** (charged user but no provider record → investigate/refund), **Status mismatch** (e.g. we say failed, VTpass says delivered). Each row has actions (requery, mark resolved, refund user, attach to user) and everything is audit-logged.
5. Imported historical transactions **never move user wallets automatically**. They feed admin reports (sales, commission, profit) and reconciliation only; a historical row is linked to a user only by an explicit admin action.
6. **Scheduled sync** (off / hourly / daily): balance snapshot + requery of open items + API import if an endpoint exists. Show last sync time and a sync log.
7. If VTpass supports a **callback/webhook URL** for transaction status, register `POST /api/v1/webhooks/vtpass` (verify per their docs, store raw payload, process idempotently) so pending transactions settle without waiting for requery.

### 5.3 Purchase flow (every service, web and mobile)

Data-driven form rendered from `service_fields`, so any new VTpass service works without new UI code:
1. User picks service → variation/plan (if any) → fills fields (phone, meter number + meter type, smartcard, profile ID, quantity, etc.).
2. **Verify** step where VTpass supports it (electricity, TV, some insurance/education) → show customer name/address before payment.
3. **Review & Confirm** panel (live, like `05-web-airtime-purchase.png`): service, beneficiary, amount, fee, discount/promo, cashback, total, wallet balance.
4. **Authorise** with 4-digit transaction PIN (or biometrics on mobile).
5. Atomically: lock wallet row (`SELECT … FOR UPDATE`), debit via ledger, create transaction `processing`, call VTpass `pay` with idempotent request_id.
6. Handle results: `delivered` → successful; `pending`/timeout → keep `pending` and requery via job (backoff: 30 s, 2 m, 5 m, 15 m, 1 h); `failed`/`reversed` → auto-refund via ledger + notify.
7. **Receipt** screen + downloadable/shareable PDF receipt (token in large monospace, copy button, share to WhatsApp), push + email + in-app notification.
8. Option to **save beneficiary** and **repeat purchase** in one tap.
9. Never double-charge: idempotency key per checkout, disable button while submitting, server rejects duplicates within a window.

### 5.4 Services to support (VTpass + extras)

From VTpass (import-driven): **Airtime** (MTN, Airtel, Glo, 9mobile), **Data bundles** (incl. SME/gifting where offered, Smile, Spectranet), **Electricity** prepaid & postpaid (all DisCos: AEDC, IKEDC, EKEDC, IBEDC, KEDCO, PHED, JED, KAEDCO, EEDC, BEDC, YEDC, ABA), **TV** (DStv, GOtv, Startimes, Showmax — incl. renew vs change bouquet), **Education** (WAEC result checker & registration, JAMB PIN), **Insurance** (third-party motor, health, home cover where available), **International airtime/data**, **Bulk SMS** (VTpass Messaging API, separate keys).

Non-VTpass, platform-native (this is "Oil • Gas" in the brand):
- **Gas (LPG) refill & cylinder delivery**: pick cylinder size (3/5/6/12.5/25/50 kg), refill vs new cylinder, delivery address (map pin), delivery slot, zone-based delivery fee, pay from wallet, order tracking (Received → Assigned → Picked up → Out for delivery → Delivered), rider assignment, proof of delivery (photo + OTP).
- **Oil / Fuel / Diesel delivery**: litres or ₦ amount, product (PMS, AGO/diesel, engine oil SKUs), minimum order, B2B option for businesses/estates/generators, same tracking pipeline.
- **Gas & oil vendor/rider portal** (simple web views): vendors see assigned orders, update status; admin manages vendors, zones, prices.

### 5.5 Payments into the wallet

- **Paystack** (primary): card, bank transfer, USSD checkout; **Dedicated Virtual Accounts** per user for transfer funding (auto-credit on webhook).
- Optional connectors (admin toggles): **Flutterwave**, **Monnify** (reserved accounts).
- Verify every webhook signature, store raw events, process idempotently, re-verify the transaction via the gateway API before crediting, credit via ledger.
- Admin-configurable funding fees (flat/% with cap), min/max funding amounts.
- Manual credit/debit by admin with mandatory reason + second-admin approval above a threshold (maker-checker), all audit-logged.

---

## 6. User features (web + mobile, identical capabilities)

- **Onboarding**: sign up (name, email, phone, password), email verification + phone OTP (Termii or similar SMS provider; admin-configurable), referral code field, accept terms & privacy policy.
- **Login**: email/phone + password; optional 2FA (TOTP / SMS OTP); "remember device"; biometric unlock on mobile; account lockout after failed attempts.
- **Transaction PIN** setup, change and reset (with OTP).
- **Dashboard** (`04-web-user-dashboard.png` / `07-mobile-home.png`): wallet balance (hide/show eye), Fund Wallet, KPI stats (total transactions, success rate, total spent), quick actions, services grid (data-driven), promo banner area, marquee, recent transactions, help / how it works / refer strip.
- **Wallet**: balance, virtual account details (copy/share), fund via card/transfer/USSD, ledger history with filters, wallet statement PDF/CSV export by date range.
- **Transactions**: list, search, filters (service, status, date), detail page, receipt PDF, requery button for pending, report-an-issue (opens support ticket prefilled).
- **Beneficiaries**: saved phones, meters, smartcards with nicknames.
- **Scheduled & recurring purchases**: e.g. ₦5,000 electricity every 1st of the month, auto-renew DStv; notify before and after; skip if insufficient balance.
- **Referrals**: unique code + link, share sheet, earnings history, admin-defined rules (bonus on referee's first funding/purchase).
- **Promo codes & cashback**: apply at checkout; cashback credited per admin rules.
- **KYC tiers** (CBN-style limits configurable by admin): Tier 1 (phone + email), Tier 2 (BVN or NIN verification via a provider such as Dojah/Prembly/Youverify — admin-configurable), Tier 3 (address + ID upload). Daily limits enforced per tier.
- **Notifications centre**: in-app list with unread badge, push (mobile), email, SMS; user notification preferences.
- **Support**: tickets with attachments, live-chat widget (§8), FAQs, WhatsApp/phone/email contacts from settings.
- **Profile & settings**: edit profile, avatar, change password, PIN, 2FA, devices & sessions (log out other devices), delete account request (NDPA-compliant), theme/language placeholder.
- **Agent/Reseller upgrade**: request upgrade → admin approves → user gets tier pricing and access to **Reseller API keys** (§10).

---

## 7. Banners, pop-ups, inline ads and marquee (one content engine, two apps)

Admin → **Promotions**:
- **Pop-up banner / flyer**: upload a flyer image (auto-resized for web and mobile), optional title, body text, CTA button text + link (internal route, deep link to a service, or external URL). Shows as a centred modal on the **user dashboard (web)** and as a modal sheet on the **mobile app home**. Options: platforms (web / iOS / Android), audience (all, new users, tier, users with zero transactions, users inactive N days, specific user IDs/CSV), start/end date-time (Africa/Lagos), priority, frequency cap (once ever / once per day / every session / every N hours), dismissible yes/no, "don't show again" checkbox.
- **Hero / slider banners**: carousel on landing page, dashboard promo area ("Top Up More, Save More!") and mobile home ("Fast. Secure. Reliable.").
- **Inline ads**: cards placed in named slots (dashboard below services, transaction success page, receipts, mobile between sections).
- **Marquee / ticker**: scrolling announcement bar (text + optional link, speed, colours) at top of user dashboard and mobile home; pause on hover/touch; respects `prefers-reduced-motion`.
- **Announcements**: dismissible top bar for maintenance or news.
- **Analytics**: impressions, unique views, clicks, CTR per banner and per platform; export CSV.
- Live preview in admin for desktop and mobile before publishing. Draft/Scheduled/Live/Expired statuses.
- All of this is served by one endpoint `GET /api/v1/content/placements?platform=web|ios|android` and pushed via SSE so new banners appear without app updates.

---

## 8. Chatbot / third-party widget scripts

Admin → **Integrations → Chatbot & Scripts**:
- Field to paste a **chatbot widget embed script** (e.g. my own Nine Energy chatbot, Tawk.to, Crisp, Tidio, Intercom, WhatsApp chat button). Toggle per surface: public site, user dashboard, admin panel (off by default).
- Optional **"Chatbot URL" mode** for mobile: a hosted chat page URL that the mobile app opens in a WebView from the floating chat bubble (`03-mobile-landing.png`) and from Support. If only a script is supplied, the API serves a minimal hosted page `/chat-widget` that loads the script, and the app opens that page.
- Separate fields for **header scripts** (Google Analytics 4, Meta Pixel, Google Tag Manager) and **body scripts**, with on/off toggles and placement.
- Security: only Super Admin can edit scripts; every change is audit-logged with a diff; a **CSP allow-list** field lets admin add the script's domains so helmet's Content-Security-Policy stays strict; scripts are never injected on payment/PIN screens.
- Floating chat button position and colour configurable; it must not cover the "Proceed to Pay" button on mobile.

---

## 9. Admin panel (`08-web-admin-dashboard.png`)

Role-based access control: **Super Admin, Admin, Finance, Support, Content Manager, Operations (gas/oil)** with granular permissions. Every admin action is audit-logged.

1. **Dashboard**: total users, total transactions, total revenue, profit, success rate (with % change and sparklines), sales overview bar chart (current vs previous period), service distribution donut, VTpass balance card, gateway balances, recent transactions, pending/failed alerts, quick actions (Manage Users, View Transactions, Update Prices, Manage Services, Generate Report, Send Notification). Date-range filter.
2. **Users**: search/filter, profile, wallet, transactions, KYC review (approve/reject with reason), tier change, suspend/ban/unblock, reset 2FA/PIN, impersonate in read-only "view as user" mode (logged), export CSV.
3. **Transactions**: all orders with filters, detail with full provider request/response, manual requery, mark resolved, refund (with approval rules), export CSV/Excel.
4. **Wallet management**: fundings, manual credit/debit (maker-checker), ledger explorer, reconciliation report (our ledger vs VTpass vs gateway), negative-balance guard.
5. **Services & catalogue**: categories, services, variations, VTpass import/sync (§5.2), manual products (gas/oil), images, sort order, featured flags, availability, min/max.
6. **Pricing**: global markup, per-service/variation selling price, tier pricing (customer/agent/reseller), discounts, convenience fees, bulk price update by %, price-change history.
7. **Gas & Oil operations**: orders board (kanban by status), vendors, riders, delivery zones + fees (map), slots, products & stock.
8. **Promotions**: banners/pop-ups/inline/marquee (§7), promo codes, cashback rules, referral rules.
9. **CMS**: landing page sections (hero text, hero image style A/B, service cards, trust bar, "Trusted by Millions" ribbon text, 3-step strip, why-choose cards, testimonials), About, FAQs, Contact details, Terms, Privacy Policy, Refund Policy, footer links, social links, SEO meta per page, logo/favicon upload.
10. **Notifications**: templates (email/SMS/push/in-app with variables), broadcast to segments, scheduled sends, delivery logs.
11. **Support**: ticket inbox with assignment, statuses, canned replies, SLA timers.
12. **Reports**: sales by service/day/week/month, profit, top users, failed-transaction analysis, funding report, referral report, gas/oil fulfilment report; export CSV/PDF.
13. **Integrations**: VTpass, Paystack, Flutterwave, Monnify, SMS (Termii), SMTP (hPanel email), KYC provider, push (Firebase Cloud Messaging + APNs key upload), chatbot & scripts, Google reCAPTCHA/Cloudflare Turnstile. Each with test button and masked keys.
14. **Settings**: site name, contacts, currency, timezone (Africa/Lagos), limits per KYC tier, funding fees, PIN rules, session timeout, maintenance mode (web + mobile message), minimum mobile app version + store links, feature flags (enable/disable any service).
15. **Admins & roles**, **Audit logs**, **System logs/health** (job queue status, last cron run, VTpass latency, error rate).

---

## 10. Extra platform features

- **Reseller API**: agents/resellers get API keys (hashed, scoped, IP allow-list) to buy services programmatically from their wallet; documented endpoints; outbound webhooks for transaction status; rate limits.
- **Bulk purchase**: upload CSV of phone numbers/amounts for airtime/data (agents/businesses), preview, confirm, progress, results report.
- **Loyalty points** (feature-flagged): points per ₦ spent, redeem for wallet credit.
- **Multi-language ready** (i18n keys; English now, Hausa/Yoruba/Igbo later).
- **Accessibility**: WCAG 2.1 AA contrast on dark theme (check yellow-on-black text sizes), keyboard navigation, focus rings, screen-reader labels, reduced motion.
- **SEO & marketing**: landing pages per service (`/services/electricity`, `/services/data`…), sitemap.xml, robots.txt, schema.org Organization markup.
- **Legal pages** with admin-editable content; cookie consent banner (essential-only by default) for NDPA 2023.

---

## 11. Security and reliability checklist

- Passwords: argon2id (or bcrypt cost ≥12). PINs hashed separately.
- Rate limits on auth, OTP, PIN, purchase and webhook endpoints; reCAPTCHA/Turnstile on signup and login after failures.
- Input validation (Zod) on every endpoint; parameterised queries only.
- RBAC middleware on every admin route; ownership checks on every user resource (no IDOR).
- Helmet + strict CSP (with admin allow-list for widget scripts), HSTS, secure cookies, CSRF for cookie auth.
- Encrypt provider secrets, electricity tokens and PINs from VTpass at rest.
- DB transactions + row locks for every wallet change; ledger is append-only; daily integrity check (cached balance == ledger sum) with admin alert.
- Idempotency keys on purchase and funding; webhook replay protection.
- Structured logs with request IDs; never log secrets, PINs, tokens or full card data.
- Automated MySQL backup guidance for hPanel in `docs/deployment.md`.
- Graceful handling when VTpass is down: show service as temporarily unavailable, queue nothing silently, never debit without a provider call record.

---

## 12. Notifications

Email (SMTP from hPanel mailbox, branded HTML templates in the dark/yellow style), SMS (Termii or admin-chosen provider), push (Firebase Cloud Messaging → Android, and APNs via FCM → iOS; send with `firebase-admin` from the API), in-app. Events: signup, OTP, login from new device, wallet funded, purchase success/failed/refunded, token delivered (include token in SMS/email), low balance, scheduled purchase reminders, KYC result, ticket replies, gas/oil order status changes, admin broadcasts.

---

## 13. Mobile app specifics

- Screens mirror the web user app: Landing/Onboarding carousel, Login, Signup, OTP, PIN setup, Home (`07-mobile-home.png`), Services list, each purchase flow (same data-driven forms), Review & Confirm, PIN/biometric sheet, Receipt (share as image/PDF), Wallet & Fund Wallet (Paystack checkout in WebView or Paystack RN SDK + virtual account details), Transactions, Transaction detail, Beneficiaries, Scheduled purchases, Gas/Oil order + live tracking, Referrals, Notifications, Support (tickets + chatbot WebView), Profile & Settings, KYC.
- Pull-to-refresh everywhere, skeleton loaders, offline banner, retry on network failure, haptics on success.
- Pop-up banner modal, inline ads and marquee rendered from the same placements API (§7).
- Push notification tap → deep link to the right screen.
- Force-update screen when API returns `426`; maintenance screen when maintenance mode is on.
- App Store/Play Store readiness: privacy policy URL, data-safety answers documented in `docs/store-listing.md`, account deletion in-app (required by both stores), screenshots generated for store listing.

---

## 14. Testing strategy (run at every stage, all green before commit/push)

- **API unit tests**: Vitest/Jest — pricing engine, ledger, request_id generator, VTpass response mapping, banner targeting/frequency logic, permission checks.
- **API integration tests**: Supertest against a real MySQL test database (Docker `mysql:8` locally/CI; migrate fresh per run). VTpass and Paystack mocked with `nock`, plus an **opt-in** sandbox suite (`npm run test:sandbox`) that hits VTpass sandbox with sandbox test numbers.
- **Web E2E**: Playwright — full journeys: signup → verify → set PIN → fund wallet (mocked webhook) → buy airtime → buy electricity (verify meter → token receipt) → see transaction; admin: login → connect VTpass (sandbox) → import products → set price → product visible to user; admin creates pop-up banner → appears on user dashboard once per frequency rule; marquee shows; chatbot script injected on allowed pages only; failed VTpass transaction auto-refunds.
- **Mobile tests**: Jest + React Native Testing Library for components; Maestro flows for login → home → buy airtime → receipt, and banner pop-up rendering. Run Maestro (or Detox) on an Android Emulator in CI (`reactivecircus/android-emulator-runner`) and on an iOS Simulator on a macOS runner.
- **Responsive checks**: Playwright projects for desktop, tablet, mobile viewports.
- **Accessibility**: `@axe-core/playwright` on key pages; zero serious violations.
- **Security**: `npm audit` (no high/critical), auth/IDOR tests, rate-limit tests.
- **CI**: GitHub Actions workflow running lint, type checks (JSDoc/ESLint), all tests and Playwright with MySQL service; screenshots uploaded as artifacts.
- Coverage target: ≥80% on `apps/api/src/services` (wallet, pricing, vtpass, banners).

---

## 15. Deployment on Hostinger hPanel

Produce `docs/deployment.md` with exact steps and make the code fit them:
- hPanel → **Websites → Add Website → Node.js Web App** (Business or Cloud plan): connect the GitHub repo (or upload zip), Node version, root `apps/api`, **build command** that installs workspaces and builds the web SPA into `apps/web/dist`, **start command** `node src/server.js`, entry file, environment variables entered in hPanel.
- hPanel → **Databases → MySQL**: create DB + user, put credentials in env; run `npm run migrate` and `npm run seed:prod` (roles, permissions, default settings, first Super Admin from env — no demo data).
- Domain + free SSL; force HTTPS; `api` served on same domain under `/api/v1` (avoids CORS for web).
- hPanel **Cron Jobs** calling `/internal/cron/*` with `CRON_SECRET` as a backup to the in-process scheduler.
- SMTP using an hPanel email account.
- Uploads folder outside the build output so redeploys don't wipe it; document backups.
- Health check `GET /api/v1/health` (DB, VTpass reachability, queue).
- Mobile: Firebase project (Android + iOS apps, `google-services.json` / `GoogleService-Info.plist` kept out of git), Android upload keystore, Apple developer certificates/profiles via `fastlane match`, Fastlane lanes for Play Console and TestFlight, API base URL per build variant via `react-native-config`.

---

## 16. Build stages (do them in order; each ends with tests → screenshots → report → commit → push)

| Stage | Scope | Done when |
|---|---|---|
| **0. Setup** | Monorepo, workspaces, ESLint/Prettier, Husky pre-commit (lint + unit tests), `.env.example`, Docker MySQL for dev/test, CI workflow, Playwright installed, logo assets extracted from `00-logo.jpg` | `npm run dev` boots API + web; CI green; first screenshot of placeholder |
| **1. Design system** | Tokens, Tailwind config, fonts, component library (§2), Storybook-lite page `/dev/components` (dev only) | Components page screenshotted at 3 widths and visually matches references |
| **2. Public website** | Landing (`01`/`02`/`03` references), services pages, About, FAQs, Contact, legal pages, header/footer, mobile drawer, CMS-ready data (seeded) | Pixel-close to references at all widths; Lighthouse ≥90 performance/accessibility/SEO on mobile |
| **3. Auth & accounts** | Signup, verify email/phone, login, 2FA, refresh rotation, forgot/reset password, PIN, sessions/devices, RBAC, admin login | E2E auth journeys green; security tests green |
| **4. Wallet & payments** | Ledger, wallets, Paystack checkout + webhooks + virtual accounts, funding fees, statements, manual credit (maker-checker) | Ledger integrity tests; funding E2E with mocked webhook |
| **5. VTpass core** | Integration settings + test connection, VTpass balance card, catalogue import + diff + auto-sync, transactions import (API/file/requery) + reconciliation, pricing engine, dynamic forms, verify, pay, requery jobs, auto-refund, receipts (PDF) | Admin imports sandbox catalogue, balance and transactions (incl. a sample VTpass CSV export); reconciliation tabs correct; user buys airtime, data, electricity (token shown), TV in sandbox; failure auto-refunds |
| **6. User dashboard** | Dashboard (`04`), airtime (`05`), electricity (`06`), all other services, transactions, beneficiaries, scheduled purchases, referrals, promo/cashback, notifications, profile, KYC, support tickets | All user screens match references; full user E2E green |
| **7. Admin panel** | Dashboard (`08`) with charts, users, transactions, wallet mgmt, catalogue, pricing, reports, roles, audit logs, settings, integrations | Admin E2E green; every action audit-logged |
| **8. Content engine** | Pop-up flyers, hero/inline banners, marquee, announcements, targeting, scheduling, frequency caps, analytics, live preview, SSE push | Banner created in admin shows on dashboard per rules; analytics recorded |
| **9. Chatbot & scripts** | Script manager, CSP allow-list, hosted `/chat-widget` page, floating button, per-surface toggles | Script appears only where enabled; CSP passes; not on PIN/payment screens |
| **10. Gas & Oil** | Products, zones, slots, ordering, tracking, vendor/rider portal, admin board | Order placed → assigned → delivered with OTP, notifications sent |
| **11. Extras** | Reseller API + keys + webhooks, bulk purchase, loyalty (flagged), PWA, i18n scaffolding, SEO, cookie consent | API docs complete; reseller E2E green |
| **12. Hardening & deploy (web)** | Security review, load test on purchase endpoint, accessibility pass, backups doc, hPanel deployment docs + scripts, production seed | Deployed to hPanel staging subdomain; smoke tests pass against it |
| **13. Mobile app** | Bare React Native CLI app (iOS + Android) with every screen in §13 consuming the same API, push notifications, biometrics, deep links, banners/marquee/pop-ups, chatbot WebView | Maestro flows green; screenshots of every screen on iOS + Android sizes |
| **14. Store readiness** | Icons, splash, store screenshots, privacy/data-safety docs, Fastlane release lanes, signed release builds | Signed AAB + IPA builds produced; `docs/store-listing.md` done |
| **15. Final QA & handover** | Full regression (web + mobile + admin), final screenshot gallery `docs/screenshots/FINAL/`, `docs/admin-guide.md` (how to connect VTpass, import products, set prices, create banners, add chatbot script), `README.md` | Everything green; tag `v1.0.0`; summary report to me |

---

## 17. Definition of done (whole project)

- [ ] Web public site, user app and admin panel complete, responsive (320 px → 1920 px), visually matching `design/reference/`.
- [ ] iOS and Android app built from one bare React Native CLI codebase (no Expo), sharing the same API and showing the same products, prices, banners, ads, marquee and notifications as the web.
- [ ] Admin can connect VTpass, see its live balance and float coverage, import **all** VTpass products and transactions (API / dashboard export / requery) with reconciliation, set prices, and those products are instantly purchasable on web and mobile.
- [ ] Admin can create pop-up flyers, hero/inline ads and a marquee that appear on the user dashboard and the mobile app with targeting, scheduling and frequency caps.
- [ ] Admin can paste a chatbot widget script (and analytics scripts) that loads on chosen surfaces, with CSP kept strict.
- [ ] Wallet uses a double-entry ledger; no double charges; failed purchases auto-refund; reconciliation report works.
- [ ] Every stage has tests passing, a stage report and screenshots in `docs/`.
- [ ] Deployed and running on Hostinger hPanel with documented steps; mobile builds ready for store submission.

---

## 18. Before you write any code

1. Read this file, save my uploaded images into `design/reference/` with the §2 names, and open every one.
2. Reply with: (a) your understanding in ≤15 bullets, (b) any conflicts or gaps you see, (c) the list of env variables/keys you will need from me (VTpass sandbox keys, Paystack test keys, SMTP, SMS provider, Firebase project files, Apple/Google developer accounts, Git remote URL, domain), and whether you have a macOS machine/runner for iOS builds, (d) confirmation of the Stage 0 plan.
3. Wait for my "go", then start **Stage 0**.

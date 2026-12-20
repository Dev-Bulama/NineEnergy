# Stage 2 — Public website

**Status:** ✅ green · **Branch:** `stage/02-public-website` → merged to `develop` · **Tag:** `v0.2.0`

## Decision: MySQL only, no Firebase

As instructed, everything lives in MySQL (hPanel). Firebase is gone from `.env.example` and from
the plan:

- **In-app notifications** (Stage 6+): a `notifications` table in MySQL, delivered live over
  Server-Sent Events with a polling fallback (hPanel's Node hosting supports long-lived HTTP).
- **iOS background push**: sent straight to Apple (APNs, token auth with a `.p8` key) through a
  pluggable `PushProvider` interface. `PUSH_PROVIDER=none|apns`.
- **Android**: background push isn't possible without FCM, so Android users get in-app
  notifications (live while the app is open, synced on resume) plus email/SMS for important
  events (failed or reversed transactions, wallet credits). If you later accept FCM _only as a
  push transport_ (no Firebase database or auth), it's one new provider class.

## What was built

- **CMS tables** (migration `20261220000002_cms`): `cms_blocks` (key + locale → JSON content,
  publish flag), `cms_pages` (slug, title, rich body JSON, SEO title/description, OG image),
  `faqs`, `contact_messages`. Seeds are insert-if-missing, so admin edits (Stage 7–8) are never
  overwritten when seeds run again.
- **Public API** (`apps/api/src/routes/public.js`): `GET /bootstrap`, `/cms/blocks/:group`
  (allow-listed groups), `/cms/pages/:slug`, `/services/pages`, `/faqs`, and `POST /contact`
  (zod-validated with the shared schema, 5 per 10 min per IP, honeypot field).
  Responses are `no-cache` + ETag, so admin edits show up immediately but unchanged content
  costs a 304.
- **Server-rendered SEO** (`services/seo.js`): per-route title, description, canonical, Open
  Graph/Twitter, robots (`noindex` on `/app`, `/admin`, `/vendor`, `/dev`), hero-image preload,
  `sitemap.xml` (static + service + CMS pages) and `robots.txt`. JSON-LD Organization in
  `index.html`.
- **First-render data**: the server embeds `bootstrap`, the landing/footer blocks, service pages
  and (per route) the CMS page or FAQs in `<script id="__NINE_DATA__" type="application/json">`
  (escaped so it can't break out of the tag). The client seeds TanStack Query from it, so public
  pages paint with no API round trip.
- **Pages** (mockups 01 + 02): landing (hero, service cards, trust bar + ribbon, 3-step strip,
  why-choose, testimonials), services index, 8 service detail pages, About, Terms, Privacy,
  Refund policy, FAQs (search + accordion), Contact (form + channels), 404. Header with services
  dropdown and a mobile drawer; footer driven by CMS.
- **Hero style A/B** — admin-switchable later (Stage 8). A = woman/yellow pill
  (mockup 01), B = bulb/cylinder with red pill (mockup 02). Stored in `landing.hero.style`.
- **Bundle work**: `@nine/shared` now has subpath exports and `sideEffects` hints, so zod only
  loads on the Contact page. Entry chunk is **576 KB → 259 KB** (84 KB gzip). zod runs in
  jitless mode so it never trips our strict CSP (no `eval`).

## Tests

| Suite                          | Result                                                  |
| ------------------------------ | ------------------------------------------------------- |
| shared unit                    | 3 / 3                                                   |
| api unit (incl. SEO, safeJson) | 11 / 11                                                 |
| web unit (UI + initial-data)   | 31 / 31                                                 |
| api integration (MySQL 8.4)    | 21 / 21                                                 |
| Playwright e2e × 3 widths      | 82 passed, 5 skipped (single-viewport tests on purpose) |
| axe WCAG 2.1 AA                | 0 serious/critical on every public page                 |
| `check:prod-build`             | dev pages absent from production bundle                 |

**Lighthouse (mobile, simulated throttling):**

| Page                    | Perf | A11y | Best practices | SEO |
| ----------------------- | ---- | ---- | -------------- | --- |
| `/`                     | 92   | 100  | 100            | 100 |
| `/services/electricity` | 95   | 100  | 100            | 100 |
| `/about`                | 95   | 100  | 100            | 100 |
| `/faqs`                 | 93   | 100  | 100            | 100 |
| `/contact`              | 91   | 100  | 100            | 100 |

## Screenshots

`docs/screenshots/stage-02-public-website/`: landing (style A and B), services,
service-electricity, about, faqs, contact, terms, not-found at 1440/768/390, plus the mobile
menu (390) and services dropdown (1440). Compared against `design/reference/01*` and `02*`.

## Needs your input / known placeholders

1. **Legal text** — Terms, Privacy and Refund policy are seeded as drafts with a visible
   "DRAFT" notice. Please provide the final text (editable in admin from Stage 7/8).
2. **Hero images** are crops of the mockups. Replace with licensed originals when you have
   them (upload via admin in Stage 8).
3. **Testimonials** are empty on purpose (no fake reviews); the section hides until real ones
   are added.
4. **Contact details** (support email, phone, WhatsApp, address) are placeholders in
   `settings` — editable in admin.
5. The chat bubble links to `/contact` for now; the chatbot arrives in Stage 9.

## Dev notes

- Local MySQL: `docker start nine-mysql` (Docker may need restarting in cloud sessions).
- `.env.example` now documents `PUSH_PROVIDER` and the `APNS_*` keys.

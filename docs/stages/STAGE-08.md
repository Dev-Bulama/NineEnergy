# Stage 8 — Content engine

**Status:** ✅ green · **Branch:** `stage/08-content` → merged to `develop` · **Tag:** `v0.8.0`

Built in four steps: 8a (API), 8b (web and Admin › Content), 8c (site text, pages and FAQs),
8d (end-to-end tests, screenshots, this report).

## What was built

### Banners

Five kinds, each with named places to show:

| Kind             | Where                                                                       |
| ---------------- | --------------------------------------------------------------------------- |
| **Pop-up flyer** | Dashboard / app home                                                        |
| **Hero slide**   | Landing page slider; dashboard promo area / app home                        |
| **Inline ad**    | Below services on the dashboard; payment successful page; receipt; app home |
| **Marquee**      | Top of the dashboard / app home                                             |
| **Announcement** | Top bar on every public and customer page                                   |

Every banner has:

- **Content:** image, title, text, button text and link. Links can be:
  - an app page (`/app/wallet`);
  - a service (`service:electricity-bill` or `service:data/mtn-data`, which opens the buy
    screen);
  - a website (`https://…`, opens in a new tab).
- **Images:** checked by their content (JPG, PNG, WebP), metadata stripped, and saved at
  web (1600 px) and phone (900 px) widths as WebP with a JPEG fallback. They are public in
  `/media/banners/<uuid>/`.
- **Platforms:** web, iOS, Android.
- **Audience:** everyone, new customers (signed up within N days), KYC tiers, customers
  with no purchases, customers inactive for N days, or specific customers (emails or
  account IDs, pasted from a CSV). Only "everyone" reaches visitors who aren't signed in.
- **Schedule:** start and end in Lagos time, plus priority.
- **States:** Draft, Scheduled, Live, Expired, Archived.
- **Frequency per customer:** every time, once per visit, once a day (Lagos day), every N
  hours, or once ever.
- **Pop-up options:** whether it can be closed, and "Don't show this again".

**How it reaches people:**

- One feed: `GET /api/v1/content/placements?platform=web|ios|android`. The server
  applies audience, schedule and frequency rules. Staff-only fields (name, audience)
  never leave the server.
- Publishing bumps `content.version` and pushes a `content` event on the existing live
  stream (SSE), so open dashboards refresh without polling. Visitors pick changes up from
  the bootstrap version, or within a minute (the visitors' feed is cached for 60 s).
- **Analytics:** impressions, unique viewers, clicks, CTR and closes, per banner, per
  platform and per day. Plus a CSV for all banners (`POST /content/events`, batched and
  rate-limited).
- **Customer view:**
  - At most one pop-up per dashboard visit.
  - Slides auto-advance every 7 s and stop on hover, focus or pause.
  - The marquee pauses on hover, focus or its button.
  - With reduced motion, slides don't auto-advance and the marquee shows as still text.

### Admin › Content (`/admin/content`)

- **Banners:** a list by type and state with reach and CTR, and a CSV of 30 days'
  analytics.
- **Editor:** image upload; targeting; Lagos dates; frequency; marquee colours with a
  contrast warning below 4.5:1; and a **live preview at desktop and phone width**.
  - The preview renders the real components in an iframe of the app's own
    `/preview/banner` page. Only this site may frame that page; every other page still
    refuses framing.
  - The preview is inert: no clicks or focus, nothing counted.
- **Analytics:** with a period filter.
- **Lifecycle:** publish, unpublish, archive. Delete only works for drafts that were never
  shown; otherwise archive, which keeps the numbers.
- **Site text:** every block of the landing page, the service pages and the footer, as a
  form generated from the block itself (lists grow, shrink and reorder).
  - The server only accepts content with the same structure as the shipped default.
  - Links must be site paths, `#sections`, `https`, `mailto` or `tel`. Images must be
    under `/img/` or `/media/`. No HTML.
  - "Reset to default" restores the shipped text.
- **Pages:** About and the legal pages as structured blocks (headings, paragraphs, lists,
  notice), with a preview. Legal pages show a "get legal sign-off" warning and can't be
  unpublished.
- **FAQs:** add, edit, hide, reorder, delete.

Every change is audit-logged; the automatic check from Stage 7 now covers 67 admin write
routes.

## Results

| Check                                      | Result                                          |
| ------------------------------------------ | ----------------------------------------------- |
| Lint (`eslint --max-warnings=0`), Prettier | ✅                                              |
| Unit (shared / api / web)                  | ✅ 24 / 64 / 31                                 |
| Integration (MySQL `nine_test`)            | ✅ 143, every admin write audited and exercised |
| E2E (Playwright, 1440 / 768 / 390)         | ✅ see below                                    |
| Production bundle has no dev pages         | ✅                                              |

New e2e suite `tests/e2e/content.spec.js`, at all three viewports:

1. **Pop-up flow:**
   - A content manager uploads a flyer, targets one customer and checks the preview at
     both widths.
   - They publish it. Another customer doesn't see it; the targeted customer does, with
     the image and a working "Buy data" link, and closes it.
   - The impression and the close are recorded, and the analytics show them.
   - Once archived, it's gone.
2. **Other banner types:** the marquee, a dismissible announcement, the payment-successful
   and receipt ads, and a landing slide each show where they belong.
3. **Site text, pages and FAQs:** edit and discard site text; legal pages are locked to
   published; a new FAQ appears on `/faqs` and is then deleted.

Every screen passes axe (WCAG 2.1 AA, serious and critical) with no horizontal scroll.

**Problems found and fixed while testing:**

- **Keystrokes lost in the editor:** the preview's pop-up took keyboard focus while the
  editor was being typed in. The preview page is now inert and out of the tab order.
- **Signed-out feed reused after sign-in:** the browser reused the cached visitors' feed
  just after signing in. Signed-in feeds now use their own URL.
- **Jumbled form fields:** MySQL's JSON type re-sorts object keys. Admin forms now follow
  the default order.
- **Flaky tests:** two failures that only showed in full runs. Axe caught a sidebar link
  mid colour transition, and two specs touched the same FAQ category in parallel. The axe
  check now waits for transitions, and the content spec uses its own FAQ category and
  archives its banners when it finishes.
- **Landing layout:** the landing slider sat between the hero and the service cards and
  broke their overlap. It now sits below the cards.

## Screenshots

`docs/screenshots/stage-08-content/` at 1440, 768 and 390 wide (`scripts/shots-stage-08.mjs`):

- **Customer:** `dashboard-popup`, `dashboard` (announcement, marquee, inline ad,
  dashboard slide), `landing` (slider).
- **Admin:** `admin-banners`, `admin-editor` (with analytics), `admin-editor-phone`,
  `admin-new-marquee`, `admin-site-text`, `admin-pages`, `admin-faqs`.

The banner artwork in the screenshots is generated placeholder art.

## ⚠️ Please confirm

These are defaults I chose; each is a one-line change.

1. **Visitors who aren't signed in** only see banners for "Everyone", with no frequency
   cap: each page view counts.
2. **One pop-up per dashboard visit**, highest priority first. If a pop-up is set to
   "every time", it shows on every visit to the dashboard.
3. **Delete vs archive:** only drafts that were never shown can be deleted. Anything shown
   is archived, so its analytics stay.
4. **Legal pages (Terms, Privacy, Refund policy) can't be unpublished** from the admin. The
   placeholder text still says it must be replaced by your legal adviser before launch.
   I haven't written legal text.
5. **Who can edit:** everything here needs the `content.manage` permission (Super Admin,
   Admin, Content manager).
6. **Inline ads are labelled "Sponsored".** Tell me if you'd rather use "Promotion" or no
   label.

## Notes

- **Mobile app:** the same feed serves iOS and Android (`platform=ios|android`); the
  Stage 13 app will render it.
- **Push for the apps:** live updates are SSE on web. The apps will refresh the feed on
  launch and foreground, with APNs for iOS later.
- **New pages:** only the four existing pages are editable; adding new public pages
  (new URLs) isn't built.

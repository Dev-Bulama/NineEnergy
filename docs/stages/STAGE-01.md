# Stage 1 — Design system

**Status:** ✅ green · **Branch:** `stage/01-design-system` → merged to `develop` · **Tag:** `v0.1.0`

## What was built

- **Design tokens from the mockups** (`packages/shared/src/constants.js` → `TOKENS`), sampled
  pixel-by-pixel from `design/reference/*.png`. Changes from the starting values in the brief:

  | Token           | Brief     | Now       | Why                                                               |
  | --------------- | --------- | --------- | ----------------------------------------------------------------- |
  | `primary`       | `#FFC107` | `#FBBC04` | Mockup buttons sample at `#F8B800`–`#FCBC00`                      |
  | `bg`            | `#0A0A0A` | `#050505` | Mockup page samples at `#040404`                                  |
  | `surface1`      | `#141414` | `#0E0E0E` | Cards sample at `#0C0C0C`                                         |
  | `surface2`      | `#1C1C1C` | `#151515` | Chips/inputs sample at `#101010`–`#141414`                        |
  | `border`        | `#2A2A2A` | `#262626` | Visual match                                                      |
  | `successStrong` | —         | `#15803D` | "Success" badge fill; mockup green fails contrast with white text |
  | `dangerStrong`  | —         | `#DC2626` | Red fills with white text (≥ 4.5:1)                               |
  | `textSubtle`    | —         | `#8A8A8A` | Placeholder/tertiary text, ≥ 4.5:1 on `bg`                        |

  Plus `surface3`, `borderStrong`, `primaryHover/Pressed`, `accentRedDeep` (#B80000, alt-landing
  pill), `warning`, `info`. Tailwind's theme is generated from the same object, so mobile
  (Stage 13) will import identical values.

- **Tailwind theme** (`apps/web/tailwind.config.js`): colours, Poppins/Inter/Caveat, radii
  (card 16, input/chip 12, pill), yellow glow shadows, card sheen, animations (shimmer, pop-in,
  slide-in, slide-up); all motion disabled under `prefers-reduced-motion`.

- **Component library** (`apps/web/src/components/ui/`, barrel `index.js`):

  | Component                           | Notes                                                                                                                                                |
  | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `Button`                            | primary / outline / secondary / ghost / danger / link; sm·md·lg·icon; `loading` disables + `aria-busy` (no double submit); `as` for links            |
  | `Card`, `SectionTitle`              | Card chrome from mockups; yellow accent bar or numbered badge ("① Enter Details") + action slot                                                      |
  | `Badge`, `StatusBadge`              | Status → tone map (successful/delivered → Success, pending, processing, failed, reversed); count badge                                               |
  | `Input`, `Select`                   | Label, required star, left icon, clear button, hint/error wired to `aria-describedby`/`aria-invalid`; native select keeps mobile pickers             |
  | `Callout`                           | Yellow tip box ("Tip: Enter your 10 or 11 digit meter number…")                                                                                      |
  | `StatCard`, `Sparkline`             | Admin KPI card layout (icon, label, value, ↑/↓ %, sparkline bottom-right); `bare` mode for the dashboard wallet strip                                |
  | `ServiceTile`                       | `grid` (dashboard "Buy Now →") and `row` (landing card with round arrow) variants; image or icon                                                     |
  | `AmountChip(Group)`                 | Radio group, kobo amounts formatted `₦1,000`, "Other", roving tabindex + arrow keys                                                                  |
  | `NetworkTile(Group)`                | Radio group with yellow border + corner check; logo image or brand wordmark fallback                                                                 |
  | `Stepper`                           | Numbered steps, progress line, `aria-current="step"`, completed state                                                                                |
  | `OrderSummary`                      | Review & Confirm / Order Summary rows, big yellow total, wallet balance (red + "Insufficient balance" when short)                                    |
  | `DataTable`                         | Real `<table>` on ≥ md; **stacked cards on mobile** (no horizontal scroll); skeleton rows; empty state; row click                                    |
  | `Modal`                             | Portal, `aria-modal`, focus trap, Escape, overlay click, focus restore, scroll lock; bottom sheet on mobile; non-dismissible option (for flyers/PIN) |
  | `Drawer`                            | Same dialog mechanics, left/right side (mobile nav)                                                                                                  |
  | `ToastProvider` / `useToast`        | `aria-live`, success/error/warning/info, auto-dismiss, max 4 visible                                                                                 |
  | `Skeleton`, `EmptyState`, `Spinner` | Shimmer placeholders (aria-hidden), empty state with action                                                                                          |

- **Dev-only showcase** `/dev/components` (`apps/web/src/pages/dev/Components.jsx`): tokens,
  type scale, every component, plus working recreations of the airtime purchase panel (`05`),
  electricity stepper + order summary (`06`), dashboard KPI strip + services (`04`), admin KPI
  cards (`08`) and recent-transactions table. Only bundled when `import.meta.env.DEV` or
  `VITE_SHOW_DEV_PAGES=true`; `npm run check:prod-build` proves it's absent from production.

- **Tooling**: screenshot script can now click a button first to capture states
  (`name=/route@Button text`); `@axe-core/playwright` added; CI runs the prod-bundle check.

## Files touched

`packages/shared/src/constants.js`, `apps/web/tailwind.config.js`, `apps/web/src/main.jsx`,
`apps/web/src/App.jsx`, `apps/web/src/lib/cn.js`, `apps/web/src/components/ui/*` (21 files),
`apps/web/src/pages/dev/Components.jsx`, `tests/e2e/components.spec.js`,
`scripts/{screenshots.mjs,check-prod-build.mjs}`, `playwright.config.js`, `eslint.config.js`
(`eqeqeq` allows `!= null`), `package.json`, `.github/workflows/ci.yml`.

## Migrations

None.

## Test results

Command: `npm test` (unit → integration → e2e → prod-build check), MySQL 8.4.

| Suite                                  | Files | Tests  | Result |
| -------------------------------------- | ----- | ------ | ------ |
| shared unit                            | 1     | 3      | ✅     |
| api unit                               | 2     | 6      | ✅     |
| web unit (components + placeholder)    | 2     | 31     | ✅     |
| api integration                        | 1     | 6      | ✅     |
| e2e (13 specs × desktop/tablet/mobile) | 2     | 39     | ✅     |
| prod bundle has no dev pages           | —     | 1      | ✅     |
| **Total**                              |       | **86** | ✅     |

E2E includes an **axe-core WCAG 2.1 AA scan with zero serious/critical violations** at all three
widths, plus keyboard checks (focus trap, Escape, focus restore). `npm audit`: 0 vulnerabilities.

## Screenshots (`docs/screenshots/stage-01-design-system/`)

| State                          | Files (`-1440`, `-768`, `-390`) |
| ------------------------------ | ------------------------------- |
| Full page (filled)             | `components-*.png`              |
| Modal open (bottom sheet ≤ sm) | `modal-open-*.png`              |
| Drawer open                    | `drawer-open-*.png`             |
| Error toast                    | `toast-error-*.png`             |
| Table loading (skeleton)       | `table-loading-*.png`           |

Empty and error states also appear inside the full-page shots (empty transactions card, phone
validation). **Review notes:** compared with `04`, `05`, `06`, `08`. Fixed after review:
KPI values truncating in 4-column grid (moved delta + sparkline to a second row, as in `08`);
stepper middle label wrapping; network wordmarks overflowing tiles at 390 px; contrast failures
found by axe (white on `#26A64A` / `#EF4444` / Glo green).

## Decisions (reversible defaults)

- Icons are **lucide outline** (as the brief specifies); the mockups use filled glyphs. Strokes
  are set to 2–2.2 so they read at the mockup weight.
- **Network logos** (MTN, Airtel, Glo, 9mobile, DisCos) are not drawn by us. They will come from
  VTpass service images at import (Stage 5); until then a brand-coloured wordmark is shown.
- "Success" badge green is darker than the mockup for WCAG AA.
- `Select` stays a native `<select>` (better on phones and for screen readers) styled like the
  DisCo picker; a searchable combobox can be added if the DisCo list needs it.

## Known limits

- The page layouts (sidebar, top bar, dashboard grids) are Stage 2 / 6 / 7 work. Stage 1 covers
  the building blocks only.
- Chart components for the admin dashboard (bar chart, donut) come with Stage 7.

## Next: Stage 2 — Public website

Landing (`01` primary hero, `02` alt hero style + "Why Choose", `03` mobile), services pages,
About, FAQs, Contact, legal pages, header/footer, mobile drawer, CMS-ready seeded content,
SEO meta + sitemap, Lighthouse ≥ 90 on mobile.

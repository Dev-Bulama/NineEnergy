# Stage 0 — Setup

**Status:** ✅ green · **Branch:** `stage/00-setup` → merged to `develop` · **Tag:** `v0.0.0`

## What was built

- **Monorepo** (npm workspaces): `apps/api`, `apps/web`, `packages/shared`; `apps/mobile` reserved
  (not a workspace yet, so hPanel installs don't pull React Native tooling).
- **API skeleton** (`apps/api`): Express 5 with helmet (strict CSP), CORS allow-list, compression,
  rate limit, cookie-parser, request-ID middleware, pino/pino-http logging with secret redaction,
  central JSON error handler (no stack leaks), `GET /api/v1/health` (DB check, 503 when degraded),
  serves `apps/web/dist` with SPA fallback (same as production on hPanel), graceful shutdown.
- **Config**: Zod-validated env (`src/config/env.js`), shared mysql2 connection options
  (`src/config/db.js`) with opt-in `DB_SSL` / `DB_ALLOW_PUBLIC_KEY_RETRIEVAL`.
- **Database**: Knex migrations + seeds. Migration `platform_base` creates `settings` and the
  MySQL-backed `jobs` queue table. Seeds split into `common/` (production-safe defaults) and `dev/`
  (demo data, never loaded when `NODE_ENV=production` or `seed:prod`).
- **Shared package**: kobo-integer money helpers (`toKobo`, `formatNaira` → `₦12,500.00`),
  constants (statuses, channels, timezone), design tokens used by Tailwind (and mobile later).
- **Web skeleton** (`apps/web`): React 18 + Vite 7 + React Router 7 + Tailwind 3 with brand tokens,
  self-hosted Poppins/Inter/Caveat (latin subsets, no third-party font CSP), branded placeholder
  page showing live API status, 404 page, SEO/OG meta, favicons.
- **Brand assets**: `scripts/extract-logo.py` → `design/brand/` + `apps/web/public/brand/`:
  transparent `emblem.png` (512/1024), vector `emblem.svg` (vtracer colour trace),
  `logo-full.png`, favicon, apple-touch and PWA icons on black. Border flood-fill with the emblem
  disc protected so the white "9" survives on dark backgrounds.
- **Tooling**: ESLint 9 flat config (React + hooks), Prettier, EditorConfig, Husky pre-commit
  (lint + format check + unit tests), `.env.example` documenting every key for all stages,
  `docker-compose.yml` (MySQL 8.4), GitHub Actions CI (MySQL service → lint, format, unit,
  integration, Playwright, `npm audit`, uploads report + screenshots as artifacts).
- **Testing harness**: Vitest projects (`unit`, `integration` with fresh-migrated test DB via
  globalSetup), Playwright with desktop/tablet/mobile projects booting the real API + built SPA
  (`scripts/e2e-server.mjs`), screenshot script (`scripts/screenshots.mjs`).

## Files touched

Root: `package.json`, `package-lock.json`, `.gitignore`, `.editorconfig`, `.prettierrc.json`,
`.prettierignore`, `.nvmrc`, `eslint.config.js`, `.env.example`, `docker-compose.yml`,
`playwright.config.js`, `.husky/pre-commit`, `.github/workflows/ci.yml`, `README.md`.
`apps/api/**`, `apps/web/**`, `apps/mobile/README.md`, `packages/shared/**`, `tests/e2e/smoke.spec.js`,
`scripts/{extract-logo.py,e2e-server.mjs,screenshots.mjs}`, `design/brand/**`, `docs/**`.

## Migrations

| File                              | Tables             |
| --------------------------------- | ------------------ |
| `20261220000001_platform_base.js` | `settings`, `jobs` |

## Test results

Command: `npm test` (= `test:unit` → `test:integration` → `test:e2e`) against MySQL 8.4 (Docker).

| Suite                          | Files | Tests  | Result |
| ------------------------------ | ----- | ------ | ------ |
| shared unit (Vitest)           | 1     | 3      | ✅     |
| api unit (Vitest)              | 2     | 6      | ✅     |
| web unit (Vitest + RTL)        | 1     | 2      | ✅     |
| api integration (Supertest)    | 1     | 6      | ✅     |
| e2e (Playwright × 3 viewports) | 1     | 12     | ✅     |
| **Total**                      |       | **29** | ✅     |

Also: `npm run lint` (0 warnings), `npm run format:check`, `npm audit` → 0 vulnerabilities.

## Screenshots (`docs/screenshots/stage-00-setup/`)

| Screen      | 1440                   | 768                   | 390                   |
| ----------- | ---------------------- | --------------------- | --------------------- |
| Placeholder | `placeholder-1440.png` | `placeholder-768.png` | `placeholder-390.png` |
| 404         | `not-found-1440.png`   | `not-found-768.png`   | `not-found-390.png`   |

Reviewed against `01-web-landing-primary.png` for brand feel (dark bg, yellow headline, red glow,
wordmark lockup). After review the header logo was enlarged to match the mockup's proportion.
It is a placeholder; the real landing page is Stage 2.

## Decisions (reversible defaults)

- **npm 11** is required (`packageManager` field; CI installs it). npm 10.9 crashes on this
  workspace's peer graph (`Cannot read properties of null (reading 'edgesOut')`).
- **Vite 7** (not 8) and **Tailwind 3.4** (JS config file holds the tokens, as the brief asks for a
  "Tailwind config").
- **Express 5** (current stable). `pino-http` stands in for morgan → pino.
- Fonts are **self-hosted** via `@fontsource` (keeps CSP strict, better Lighthouse). "Caveat" is
  the script accent font.
- Stage branches and tags stay **local**; work is pushed to the session branch
  `claude/wizardly-thompson-2imlxq` (only branch this environment may push).
- Docker daemon had to be started manually in this cloud container (`dockerd`).

## Known limits

- CI ran green on GitHub Actions (run 50685674165): lint, format, unit, integration on MySQL 8.4, Playwright, audit.
- No auth, wallet or VTpass yet (Stages 3–5). `jobs` table exists but the worker comes later.
- `emblem.svg` is an automatic trace: fine for app icons/splash; a hand-cleaned vector from the
  original artwork would be sharper if you have it.

## Next: Stage 1 — Design system

Tokens, Tailwind theme refinement, component library (Button, Card, StatCard, ServiceTile,
AmountChip, NetworkTile, Stepper, OrderSummary, DataTable, Badge, Modal, Drawer, Toast, Skeleton,
EmptyState), dev-only `/dev/components` page, screenshots at 3 widths vs references.

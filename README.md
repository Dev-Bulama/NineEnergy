# The Nine Energy

**Oil • Gas • Electricity.** A Nigerian utilities and bills-payment platform: public website,
user dashboard, admin panel, and (later) iOS + Android apps, all on one Node.js + MySQL backend.

> Full product brief: [`PROMPT.md`](PROMPT.md) · Design mockups: [`design/reference/`](design/reference/)
> · Stage reports: [`docs/stages/`](docs/stages/)

## Stack

| Part              | Tech                                                                              |
| ----------------- | --------------------------------------------------------------------------------- |
| `apps/api`        | Node.js 22, Express 5, Knex + mysql2 (MySQL 8 / MariaDB 10.6+), Zod, pino         |
| `apps/web`        | React 18, Vite, React Router, Tailwind CSS 3, lucide-react, self-hosted fonts     |
| `apps/mobile`     | Bare React Native CLI (Stage 13)                                                  |
| `packages/shared` | Money helpers (kobo integers), constants, design tokens, Zod schemas (shared)     |
| Tests             | Vitest + Supertest (unit / integration on real MySQL), Playwright (E2E, 3 widths) |

## Quick start (local)

Requirements: Node ≥ 20.19 (22 recommended), **npm 11** (`npm i -g npm@11`), Docker.

```bash
cp .env.example .env          # then fill in secrets (see comments in the file)
docker compose up -d mysql    # MySQL 8.4 on :3306 (root/root)
npm install
npm run migrate && npm run seed
npm run dev                   # API :4000 + web :5173 (proxies /api to the API)
```

For local Docker MySQL set `DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true` in `.env`.

## Scripts

| Command                    | What it does                                                    |
| -------------------------- | --------------------------------------------------------------- |
| `npm run dev`              | API (watch mode) + Vite dev server                              |
| `npm run build`            | Build the web SPA into `apps/web/dist` (served by the API)      |
| `npm start`                | Start the API (production entry: `apps/api/src/server.js`)      |
| `npm run migrate` / `seed` | Knex migrations / seeds (`seed:prod` = no demo data)            |
| `npm run lint` / `format`  | ESLint / Prettier                                               |
| `npm run test:unit`        | Unit tests in every workspace                                   |
| `npm run test:integration` | API integration tests against a freshly migrated `DB_NAME_TEST` |
| `npm run test:e2e`         | Playwright (desktop 1440, tablet 768, mobile 390)               |
| `npm test`                 | All of the above                                                |
| `npm run screenshots`      | `node scripts/screenshots.mjs <stage-folder> name=/route ...`   |
| `npm run logo`             | Re-extract brand assets from `design/reference/00-logo.jpg`     |

## Repository layout

```
apps/api        Express REST API under /api/v1; also serves apps/web/dist
apps/web        Public site (/), user app (/app/*), admin (/admin/*)
apps/mobile     React Native app (Stage 13)
packages/shared Shared JS used by API, web and mobile
design/         reference mockups + extracted brand assets
docs/           stages/, screenshots/, api/, deployment notes
tests/e2e       Playwright specs
scripts/        logo extraction, screenshots, e2e server
```

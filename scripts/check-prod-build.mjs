/**
 * Builds the web app WITHOUT dev pages and fails if any dev-only page leaked into the bundle.
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const env = { ...process.env, NODE_ENV: 'production' };
delete env.VITE_SHOW_DEV_PAGES;
execSync('npm run build', { stdio: 'inherit', env });

const dist = path.resolve('apps/web/dist/assets');
const leaks = fs
  .readdirSync(dist)
  .filter((f) => f.endsWith('.js'))
  .filter((f) =>
    /Component Library|dev\/components/.test(fs.readFileSync(path.join(dist, f), 'utf8')),
  );
if (leaks.length) {
  console.error('Dev-only pages leaked into the production bundle:', leaks);
  process.exit(1);
}
console.log('OK: production bundle contains no dev-only pages.');

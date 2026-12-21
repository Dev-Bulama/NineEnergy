import { createApp } from '../../../src/app.js';
import { createDb } from '../../../src/db/knex.js';

/** Every non-GET /admin route the API serves, as "METHOD /path" (e.g. "PATCH /admin/users/:id"). */
export async function adminWriteRoutes() {
  const db = createDb();
  try {
    const app = createApp({ db });
    const out = new Set();
    const walk = (stack) => {
      for (const layer of stack) {
        if (layer.route) {
          for (const m of Object.keys(layer.route.methods))
            if (m !== 'get' && m !== 'head' && layer.route.path.startsWith?.('/admin/'))
              out.add(`${m.toUpperCase()} ${layer.route.path}`);
        } else if (layer.handle?.stack) walk(layer.handle.stack);
      }
    };
    walk((app.router || app._router).stack);
    const { AUDIT_EXEMPT } = await import('../../../src/middleware/auditCoverage.js');
    return [...out].filter((r) => !AUDIT_EXEMPT.some((re) => re.test(r))).sort();
  } finally {
    await db.destroy();
  }
}

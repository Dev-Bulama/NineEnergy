/** Add demo customers and order history to the current (non-production) database. */
import { createDb } from '../apps/api/src/db/knex.js';
import { seedDemoActivity } from '../apps/api/src/db/demo/activity.js';

const db = createDb();
console.log(await seedDemoActivity(db, { seed: Number(process.argv[2]) || 9 }));
await db.destroy();

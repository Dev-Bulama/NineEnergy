/** Starts the API and website server. Loaded by server.js. */
import { env } from './config/env.js';
import { logger } from './lib/logger.js';
import { db } from './db/knex.js';
import { createApp } from './app.js';
import { startScheduler } from './jobs/index.js';

const app = createApp({ db });

const server = app.listen(env.PORT, () => {
  logger.info(`The Nine Energy API listening on :${env.PORT} (${env.NODE_ENV})`);
});
if (env.SCHEDULER === 'on') startScheduler(db);

async function shutdown(signal) {
  logger.info({ signal }, 'Shutting down');
  server.close(async () => {
    await db.destroy().catch(() => {});
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (err) => logger.error({ err }, 'unhandledRejection'));

import { logger } from '../lib/logger.js';
import { audit } from '../auth/audit.js';
import { getSetting } from '../services/settings.js';
import { checkLedgerIntegrity } from '../wallet/ledger.js';
import { reconcilePendingFundings } from '../wallet/funding.js';
import { requeryDue } from '../orders/purchase.js';
import { snapshotBalance } from '../vtpass/reconcile.js';
import { syncCatalogue } from '../catalogue/importer.js';
import { runDueSchedules, sendScheduleReminders } from '../orders/scheduled.js';
import { runDueBroadcasts } from '../admin/broadcasts.js';
import { deliverDue } from '../reseller/webhooks.js';
import { resumeBatches } from '../orders/bulk.js';
import { resendWaitingEmails } from '../auth/emailResends.js';
import { runJob, lastRun, logJobError } from './runner.js';
import { isDbUnavailable, isSchemaMissing, errTag } from '../lib/dbErrors.js';

/** Jobs runnable by the in-process scheduler, hPanel Cron Jobs (/internal/cron/:job) or admins. */
export const JOBS = {
  'ledger-integrity': async (db) => {
    const result = await checkLedgerIntegrity(db);
    if (!result.ok) {
      logger.error({ result }, 'LEDGER INTEGRITY CHECK FAILED');
      await audit(db, null, {
        actorId: null,
        action: 'ledger.integrity_failed',
        entityType: 'ledger',
        after: result,
      });
    }
    return result;
  },
  'reconcile-fundings': (db) => reconcilePendingFundings(db),
  'requery-transactions': (db) => requeryDue(db),
  'vtpass-balance': async (db) => ({ balance: await snapshotBalance(db, 'job') }),
  'catalogue-sync': (db) => syncCatalogue(db),
  'scheduled-purchases': (db) => runDueSchedules(db),
  'schedule-reminders': (db) => sendScheduleReminders(db),
  broadcasts: (db) => runDueBroadcasts(db),
  'webhooks-out': (db) => deliverDue(db),
  'bulk-purchases': (db) => resumeBatches(db),
  'email-resends': (db) => resendWaitingEmails(db),
};

const MIN = 60_000;
const due = async (db, name, everyMs) => {
  const last = await lastRun(db, name);
  return !last || Date.now() - new Date(last.started_at).getTime() >= everyMs;
};

/**
 * In-process scheduler (hPanel has no Redis/queue). Checks every 30 s which jobs are due;
 * GET_LOCK keeps multiple Node processes from running the same job twice.
 */
export function startScheduler(db) {
  let busy = false;
  let failures = 0; // consecutive failed ticks, so a lasting outage is visible in the log
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const sync = await getSetting(db, 'vtpass.sync');
      const plan = [
        ['requery-transactions', sync.requery ? 0 : Infinity],
        ['scheduled-purchases', MIN],
        ['broadcasts', MIN],
        ['webhooks-out', MIN],
        ['bulk-purchases', MIN],
        ['email-resends', 5 * MIN],
        ['schedule-reminders', 30 * MIN],
        ['reconcile-fundings', 10 * MIN],
        ['vtpass-balance', (sync.balanceEveryMinutes || 15) * MIN],
        [
          'catalogue-sync',
          sync.catalogue === 'hourly'
            ? 60 * MIN
            : sync.catalogue === 'daily'
              ? 24 * 60 * MIN
              : Infinity,
        ],
        ['ledger-integrity', 24 * 60 * MIN],
      ];
      for (const [name, every] of plan) {
        if (every === Infinity) continue;
        if (every > 0 && !(await due(db, name, every))) continue;
        await runJob(db, name, JOBS[name]).catch((err) => logJobError(name, err));
      }
      if (failures) logger.info({ afterFailures: failures }, 'scheduler recovered');
      failures = 0;
    } catch (err) {
      failures += 1;
      // Full error code (ECONNRESET, ER_ACCESS_DENIED_ERROR, …) through the safe serializer.
      (failures >= 3 ? logger.error : logger.warn).call(
        logger,
        { err, consecutiveFailures: failures, database: isDbUnavailable(err) },
        `scheduler tick failed${errTag(err)}${isSchemaMissing(err) ? ': run npm run migrate' : ''}`,
      );
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(tick, 30_000);
  timer.unref();
  setTimeout(tick, 5_000).unref();
  return () => clearInterval(timer);
}

import { HttpError } from '../lib/errors.js';
import { getSetting } from '../services/settings.js';
import { getAccess } from '../auth/users.js';

/** 1.10.2 vs 1.9.0 → 1 ; non-numeric parts count as 0. */
export function compareVersions(a, b) {
  const pa = String(a)
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const pb = String(b)
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

// /content/events (analytics) and /waitlist (launch sign-ups) move no money; they keep
// working while purchases are paused.
const OPEN_PATHS = [
  '/auth/',
  '/admin/',
  '/account/',
  '/health',
  '/bootstrap',
  '/content/events',
  '/waitlist',
];
const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Platform guards for the API router:
 * - mobile apps below `app.minVersion` get 426 UPGRADE_REQUIRED;
 * - in maintenance mode customers can browse and sign in, but nothing that changes data
 *   (purchases, funding, schedules, tickets) goes through. Staff are never blocked.
 */
export function platformGuards({ db }) {
  return async (req, _res, next) => {
    try {
      const platform = req.get('x-app-platform');
      const version = req.get('x-app-version');
      if ((platform === 'ios' || platform === 'android') && version && req.path !== '/bootstrap') {
        const min = (await getSetting(db, 'app.minVersion'))?.[platform];
        if (min && compareVersions(version, min) < 0)
          throw new HttpError(426, 'UPGRADE_REQUIRED', 'Please update the app to continue.', {
            minVersion: min,
          });
      }
      if (!SAFE.has(req.method) && !OPEN_PATHS.some((p) => req.path.startsWith(p))) {
        if (await getSetting(db, 'maintenance.enabled')) {
          const staff = req.user ? (await getAccess(db, req.user.id)).isStaff : false;
          if (!staff)
            throw new HttpError(
              503,
              'MAINTENANCE',
              (await getSetting(db, 'maintenance.message')) ||
                'We’re doing some maintenance. Please try again shortly.',
            );
        }
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

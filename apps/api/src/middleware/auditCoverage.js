/**
 * Every successful admin write must leave an audit-log entry. `audit()` marks the request;
 * this checks the mark when the response finishes. Tests fail on a miss (see
 * tests/integration/setup.js); in production the miss is logged so it can be fixed.
 */

// Read-only POSTs: they compute something and change nothing.
export const AUDIT_EXEMPT = [
  /^POST \/admin\/broadcasts\/preview$/, // audience count and rendered message only
  /^POST \/admin\/gift-vouchers\/preview$/, // how many customers a voucher would reach
];

const misses = [];
const hits = new Set();
export const unauditedAdminWrites = () => [...misses];
/** Routes that completed successfully (tests use this to prove every route is exercised). */
export const adminWritesSeen = () => [...hits];

/** Mount on the API router (paths there start at /admin). */
export function auditCoverage({ logger } = {}) {
  return (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
    if (!req.path.startsWith('/admin/')) return next();
    const path = req.path;
    res.on('finish', () => {
      if (res.statusCode >= 400) return;
      const route = `${req.method} ${req.route?.path || path}`;
      hits.add(route);
      if (req.audited) return;
      if (AUDIT_EXEMPT.some((re) => re.test(route))) return;
      misses.push(route);
      logger?.warn({ route, requestId: req.id }, 'admin write finished without an audit entry');
    });
    next();
  };
}

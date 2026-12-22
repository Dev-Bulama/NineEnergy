import { HttpError } from '../lib/errors.js';
import { safeEqual } from '../lib/crypto.js';
import { COOKIES } from '../auth/transport.js';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF protection for cookie-authenticated requests:
 *  1. Unsafe requests must be JSON (or multipart for uploads) — a cross-site form can't send that
 *     without a CORS preflight, which our allow-list refuses.
 *  2. When the browser carries our session cookies, the X-CSRF-Token header must match the
 *     nine_csrf cookie (double-submit). Bearer-token (mobile) requests carry no ambient
 *     credentials and are exempt. Webhooks are mounted outside this middleware.
 */
export function csrfProtection() {
  return (req, _res, next) => {
    if (SAFE.has(req.method)) return next();
    const type = req.get('content-type') || '';
    const hasBody = Number(req.get('content-length') || 0) > 0 || req.get('transfer-encoding');
    if (hasBody && !/^application\/json\b/i.test(type) && !/^multipart\/form-data\b/i.test(type)) {
      return next(new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Send JSON.'));
    }
    const bearer = (req.get('authorization') || '').startsWith('Bearer ');
    // The reseller API authenticates only with X-API-Key and ignores cookies entirely.
    if (req.path.startsWith('/reseller/') && req.get('x-api-key')) return next();
    const cookieAuth = req.cookies?.[COOKIES.access] || req.cookies?.[COOKIES.refresh];
    if (bearer || !cookieAuth) return next();
    const cookie = req.cookies?.[COOKIES.csrf];
    const header = req.get('x-csrf-token');
    if (!cookie || !header || !safeEqual(cookie, header)) {
      return next(
        new HttpError(
          403,
          'CSRF_FAILED',
          'Your session check failed. Refresh the page and try again.',
        ),
      );
    }
    next();
  };
}

import { ZodError } from 'zod';
import { HttpError } from '../lib/errors.js';
import { isDbUnavailable, isSchemaMissing, errTag } from '../lib/dbErrors.js';

export function notFound(req, _res, next) {
  next(new HttpError(404, 'NOT_FOUND', `Route ${req.method} ${req.originalUrl} not found`));
}

/**
 * Central error handler. Never leaks stack traces or internals to clients.
 * @param {import('pino').Logger} logger
 */
export function errorHandler(logger) {
  return (err, req, res, _next) => {
    let status = 500;
    let body = { code: 'INTERNAL_ERROR', message: 'Something went wrong. Please try again.' };

    if (err instanceof HttpError) {
      status = err.status;
      body = {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      };
    } else if (err instanceof ZodError) {
      status = 422;
      const fields = {};
      for (const i of err.issues) {
        const key = i.path.join('.') || '_';
        fields[key] ??= i.message;
      }
      body = {
        code: 'VALIDATION_ERROR',
        message: 'Please check the highlighted fields.',
        details: {
          fields,
          issues: err.issues.map(({ path, message, code }) => ({ path, message, code })),
        },
      };
    } else if (err?.type === 'entity.parse.failed') {
      status = 400;
      body = { code: 'BAD_JSON', message: 'Malformed JSON body' };
    } else if (err?.status === 404 || err?.statusCode === 404) {
      // A missing static file (serve-static with fallthrough off).
      status = 404;
      body = { code: 'NOT_FOUND', message: 'Not found' };
    } else if (err?.type === 'entity.too.large') {
      status = 413;
      body = { code: 'PAYLOAD_TOO_LARGE', message: 'Request body too large' };
    } else if (isDbUnavailable(err)) {
      // Say what actually happened (and that retrying is right); details stay in the log.
      status = 503;
      body = {
        code: 'DATABASE_UNAVAILABLE',
        message: 'We can’t reach our database right now. Please try again in a moment.',
      };
      res.set('Retry-After', '5');
    } else if (isSchemaMissing(err)) {
      status = 503;
      body = {
        code: 'SETUP_INCOMPLETE',
        message: 'This service is still being set up. Please try again shortly.',
      };
    }

    if (status >= 500) {
      // One line with everything needed to trace the request; err goes through the safe
      // serializer in lib/logger.js (no SQL, no bound values, no secrets).
      logger.error(
        {
          reqId: req.id,
          method: req.method,
          route: String(req.originalUrl || req.url).split('?')[0], // query may hold secrets
          routePattern: req.route?.path,
          userId: req.user?.id,
          status,
          err,
        },
        body.code === 'DATABASE_UNAVAILABLE'
          ? `database unavailable${errTag(err)}`
          : body.code === 'SETUP_INCOMPLETE'
            ? `database tables missing: run npm run migrate${errTag(err)}`
            : `Unhandled error${errTag(err)}`,
      );
    }
    res.status(status).json({ error: { ...body, requestId: req.id } });
  };
}

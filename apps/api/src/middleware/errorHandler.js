import { ZodError } from 'zod';
import { HttpError } from '../lib/errors.js';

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
    }

    if (status >= 500) logger.error({ err, reqId: req.id }, 'Unhandled error');
    res.status(status).json({ error: { ...body, requestId: req.id } });
  };
}

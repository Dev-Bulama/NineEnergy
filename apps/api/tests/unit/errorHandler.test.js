import { describe, it, expect, vi } from 'vitest';
import { z } from 'zod';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { HttpError } from '../../src/lib/errors.js';

function handle(err) {
  const logger = { error: vi.fn() };
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  errorHandler(logger)(err, { id: 'req-1' }, res, () => {});
  return { logger, status: res.status.mock.calls[0][0], body: res.json.mock.calls[0][0] };
}

describe('errorHandler', () => {
  it('maps HttpError', () => {
    const { status, body } = handle(new HttpError(403, 'FORBIDDEN', 'No'));
    expect(status).toBe(403);
    expect(body.error).toMatchObject({ code: 'FORBIDDEN', message: 'No', requestId: 'req-1' });
  });

  it('maps ZodError to 422', () => {
    const r = z.object({ a: z.string() }).safeParse({});
    const { status, body } = handle(r.error);
    expect(status).toBe(422);
    expect(body.error.code).toBe('VALIDATION_ERROR');
  });

  it('hides internals on unknown errors and logs them', () => {
    const { status, body, logger } = handle(new Error('db password is hunter2'));
    expect(status).toBe(500);
    expect(JSON.stringify(body)).not.toContain('hunter2');
    expect(logger.error).toHaveBeenCalled();
  });
});

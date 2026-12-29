import { describe, it, expect, vi } from 'vitest';
import { requestId } from '../../src/middleware/requestId.js';

function run(incoming) {
  const req = { get: () => incoming };
  const res = { setHeader: vi.fn() };
  const next = vi.fn();
  requestId()(req, res, next);
  return { req, res, next };
}

describe('requestId middleware', () => {
  it('generates a UUID when none is supplied', () => {
    const { req, res, next } = run(undefined);
    expect(req.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.setHeader).toHaveBeenCalledWith('X-Request-Id', req.id);
    expect(next).toHaveBeenCalled();
  });

  it('reuses a safe incoming id', () => {
    expect(run('abc12345-xyz').req.id).toBe('abc12345-xyz');
  });

  it('rejects unsafe incoming ids (header injection, too short)', () => {
    // A fresh UUID replaces them. (Not "doesn't contain 'bad'": that is valid hex.)
    expect(run('bad id\r\nx').req.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(run('short').req.id).toMatch(/^[0-9a-f-]{36}$/);
  });
});

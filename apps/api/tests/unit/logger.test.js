import { Writable } from 'node:stream';
import pino from 'pino';
import { describe, it, expect } from 'vitest';
import { REDACT_PATHS, redactUrl } from '../../src/lib/logger.js';

describe('log redaction', () => {
  it('never writes keys, secrets, PINs or tokens', () => {
    let out = '';
    const sink = new Writable({
      write(chunk, _e, cb) {
        out += chunk;
        cb();
      },
    });
    const log = pino({ redact: { paths: REDACT_PATHS, censor: '[REDACTED]' } }, sink);
    log.info({
      req: {
        headers: {
          authorization: 'Bearer abc.def',
          cookie: 'nine_at=1',
          'x-api-key': 'nk_123456789abc_SECRETPART',
          'x-csrf-token': 'csrf',
        },
      },
      body: { pin: '2580', password: 'hunter2', token: '1234-5678', webhookSecret: 'whsec_x' },
    });
    for (const leaked of [
      'abc.def',
      'nine_at',
      'SECRETPART',
      '2580',
      'hunter2',
      '1234-5678',
      'whsec_x',
    ])
      expect(out).not.toContain(leaked);
  });

  it('strips secrets from logged URLs (reset and verify links)', () => {
    expect(redactUrl('/reset-password?token=abc123&next=%2Fapp')).toBe(
      '/reset-password?token=REDACTED&next=%2Fapp',
    );
    expect(redactUrl('/api/v1/x?code=999&page=2&api_key=k')).toBe(
      '/api/v1/x?code=REDACTED&page=2&api_key=REDACTED',
    );
    expect(redactUrl('/app/wallet')).toBe('/app/wallet');
  });

  it('keeps error codes readable (SMTP, database) while hiding codes in request bodies', () => {
    let out = '';
    const sink = new Writable({
      write(chunk, _e, cb) {
        out += chunk;
        cb();
      },
    });
    const log = pino({ redact: { paths: REDACT_PATHS, censor: '[REDACTED]' } }, sink);
    log.error({ err: { message: 'Invalid login', code: 'EAUTH' }, body: { code: '482913' } });
    expect(out).toContain('EAUTH');
    expect(out).not.toContain('482913');
  });
});

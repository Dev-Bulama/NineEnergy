import crypto from 'node:crypto';
import { describe, it, expect } from 'vitest';
import { parseIpEntry, ipAllowed } from '../../src/reseller/keys.js';
import { sign } from '../../src/reseller/webhooks.js';

describe('reseller keys', () => {
  it('parses IP addresses and ranges', () => {
    expect(parseIpEntry('102.89.3.4')).toMatchObject({ prefix: 32, family: 'ipv4' });
    expect(parseIpEntry('102.89.0.0/16')).toMatchObject({ prefix: 16 });
    expect(parseIpEntry('2001:db8::/32')).toMatchObject({ family: 'ipv6', prefix: 32 });
    for (const bad of ['300.1.1.1', '1.2.3.4/33', 'example.com', '1.2.3.4/8/1', ''])
      expect(parseIpEntry(bad)).toBeNull();
  });

  it('checks the allow-list (empty allows everyone)', () => {
    expect(ipAllowed('41.58.1.2', [])).toBe(true);
    expect(ipAllowed('102.89.200.1', ['102.89.0.0/16'])).toBe(true);
    expect(ipAllowed('::ffff:102.89.200.1', ['102.89.0.0/16'])).toBe(true);
    expect(ipAllowed('102.90.0.1', ['102.89.0.0/16', '41.58.1.2'])).toBe(false);
    expect(ipAllowed('41.58.1.2', ['102.89.0.0/16', '41.58.1.2'])).toBe(true);
    expect(ipAllowed(undefined, ['41.58.1.2'])).toBe(false);
  });
});

describe('webhook signatures', () => {
  it('signs "<t>.<body>" with HMAC-SHA256', () => {
    const body = '{"id":"evt_1"}';
    const sig = sign('whsec_test', body, 1_700_000_000);
    const expected = crypto
      .createHmac('sha256', 'whsec_test')
      .update(`1700000000.${body}`)
      .digest('hex');
    expect(sig).toBe(`t=1700000000,v1=${expected}`);
  });
});

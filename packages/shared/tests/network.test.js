import { describe, expect, it } from 'vitest';
import { detectNetwork, prefixTyped, serviceForNetwork, serviceNetwork } from '../src/network.js';

describe('detectNetwork', () => {
  it('reads the prefix in every format people type', () => {
    expect(detectNetwork('08031234567')).toEqual({ network: 'mtn', name: 'MTN', complete: true });
    expect(detectNetwork('+234 802 123 4567')).toMatchObject({ network: 'airtel', complete: true });
    expect(detectNetwork('2348051234567')?.network).toBe('glo');
    expect(detectNetwork('8091234567')?.network).toBe('9mobile');
    expect(detectNetwork('0916')).toEqual({ network: 'mtn', name: 'MTN', complete: false });
  });
  it('waits for four digits and gives up on unknown prefixes', () => {
    expect(detectNetwork('080')).toBeNull();
    expect(prefixTyped('080')).toBe(false);
    expect(detectNetwork('0800 123 4567')).toBeNull();
    expect(prefixTyped('0800')).toBe(true);
    expect(detectNetwork('abcd')).toBeNull();
  });
});

describe('services', () => {
  it('maps VTpass codes to networks and picks the plainest service', () => {
    expect(serviceNetwork('etisalat-data')).toBe('9mobile');
    expect(serviceNetwork('dstv')).toBeNull();
    const services = [{ code: 'glo-sme-data' }, { code: 'glo-data' }, { code: 'mtn-data' }];
    expect(serviceForNetwork(services, 'glo').code).toBe('glo-data');
    expect(serviceForNetwork(services, 'airtel')).toBeNull();
  });
});

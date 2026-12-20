import { describe, it, expect } from 'vitest';
import { toKobo, formatNaira } from '../src/index.js';

describe('toKobo', () => {
  it('converts whole and fractional naira without float error', () => {
    expect(toKobo(100)).toBe(10000);
    expect(toKobo('12500.5')).toBe(1250050);
    expect(toKobo('0.1')).toBe(10);
    expect(toKobo('0.29')).toBe(29);
    expect(toKobo('1,000.00')).toBe(100000);
    expect(toKobo('-5')).toBe(-500);
  });

  it('rejects invalid input', () => {
    expect(() => toKobo('abc')).toThrow(TypeError);
    expect(() => toKobo('1.234')).toThrow(TypeError);
    expect(() => toKobo('')).toThrow(TypeError);
  });
});

describe('formatNaira', () => {
  it('formats kobo with separators and 2 decimals', () => {
    expect(formatNaira(1250000)).toBe('₦12,500.00');
    expect(formatNaira(10000)).toBe('₦100.00');
    expect(formatNaira(5)).toBe('₦0.05');
    expect(formatNaira(0)).toBe('₦0.00');
    expect(formatNaira(-150)).toBe('-₦1.50');
    expect(formatNaira(1285075000)).toBe('₦12,850,750.00');
    expect(formatNaira(123456789n, { symbol: false })).toBe('1,234,567.89');
  });
});

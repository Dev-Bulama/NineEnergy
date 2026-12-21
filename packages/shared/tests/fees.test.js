import { describe, it, expect } from 'vitest';
import { gatewayFee, fundingQuote } from '../src/fees.js';

// Paystack local cards: 1.5% + ₦100 (₦100 waived under ₦2,500), capped at ₦2,000.
const CARD = { bps: 150, flat: 10_000, flatFrom: 250_000, cap: 200_000 };

describe('funding fees', () => {
  it('computes gateway fees with waiver and cap', () => {
    expect(gatewayFee(100_000, CARD)).toBe(1_500); // ₦1,000 → ₦15
    expect(gatewayFee(250_000, CARD)).toBe(13_750); // ₦2,500 → ₦37.50 + ₦100
    expect(gatewayFee(50_000_000, CARD)).toBe(200_000); // capped at ₦2,000
  });

  it('grosses up so the wallet receives exactly the amount', () => {
    for (const amount of [
      10_000, 100_000, 245_000, 246_000, 250_000, 1_000_000, 13_000_000, 50_000_000,
    ]) {
      const q = fundingQuote(amount, CARD, 'customer');
      expect(q.gross - gatewayFee(q.gross, CARD)).toBeGreaterThanOrEqual(amount);
      expect(q.gross - 1 - gatewayFee(q.gross - 1, CARD)).toBeLessThan(amount); // minimal
      expect(q.fee).toBe(q.gross - q.amount);
      expect(Number.isInteger(q.fee)).toBe(true);
    }
    expect(fundingQuote(100_000, CARD)).toEqual({ amount: 100_000, fee: 1_523, gross: 101_523 });
  });

  it('platform bearer or no rule means no customer fee', () => {
    expect(fundingQuote(100_000, CARD, 'platform')).toEqual({
      amount: 100_000,
      fee: 0,
      gross: 100_000,
    });
    expect(fundingQuote(100_000, null)).toEqual({ amount: 100_000, fee: 0, gross: 100_000 });
    expect(() => fundingQuote(0, CARD)).toThrow();
    expect(() => fundingQuote(1.5, CARD)).toThrow();
  });
});

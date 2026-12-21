import { describe, it, expect } from 'vitest';
import { nextRunAt } from '../../src/orders/scheduled.js';
import { pickCashbackRule, cashbackAmount } from '../../src/promotions/cashback.js';
import { promoDiscount, normalizeCode } from '../../src/promotions/promo.js';
import { namesMatch } from '../../src/kyc/index.js';
import { sniff } from '../../src/lib/uploads.js';
import { lagosDayStart } from '../../src/orders/purchase.js';

const iso = (d) => d?.toISOString();

describe('nextRunAt (Africa/Lagos, UTC+1)', () => {
  const after = new Date('2026-12-21T10:00:00Z'); // Mon 21 Dec, 11:00 Lagos
  it('daily: later today if the time is still ahead, else tomorrow', () => {
    expect(iso(nextRunAt({ frequency: 'daily', time_of_day: '18:30' }, after))).toBe(
      '2026-12-21T17:30:00.000Z',
    );
    expect(iso(nextRunAt({ frequency: 'daily', time_of_day: '09:00' }, after))).toBe(
      '2026-12-22T08:00:00.000Z',
    );
  });
  it('weekly: the next matching weekday', () => {
    expect(
      iso(nextRunAt({ frequency: 'weekly', day_of_week: 5, time_of_day: '08:00' }, after)),
    ).toBe('2026-12-25T07:00:00.000Z');
    // Same weekday but the time has passed → next week
    expect(
      iso(nextRunAt({ frequency: 'weekly', day_of_week: 1, time_of_day: '08:00' }, after)),
    ).toBe('2026-12-28T07:00:00.000Z');
  });
  it('monthly: rolls into next month (and next year)', () => {
    expect(
      iso(nextRunAt({ frequency: 'monthly', day_of_month: 1, time_of_day: '08:00' }, after)),
    ).toBe('2027-01-01T07:00:00.000Z');
    expect(
      iso(nextRunAt({ frequency: 'monthly', day_of_month: 28, time_of_day: '08:00' }, after)),
    ).toBe('2026-12-28T07:00:00.000Z');
  });
  it('once: the chosen date, or null if it has passed', () => {
    expect(
      iso(nextRunAt({ frequency: 'once', start_date: '2026-12-24', time_of_day: '23:30' }, after)),
    ).toBe('2026-12-24T22:30:00.000Z');
    expect(
      nextRunAt({ frequency: 'once', start_date: '2026-12-20', time_of_day: '08:00' }, after),
    ).toBeNull();
  });
  it('a Lagos day starts at 23:00 UTC the evening before', () => {
    expect(iso(lagosDayStart(new Date('2026-12-21T23:30:00Z')))).toBe('2026-12-21T23:00:00.000Z');
    expect(iso(lagosDayStart(new Date('2026-12-21T22:30:00Z')))).toBe('2026-12-20T23:00:00.000Z');
  });
});

describe('cashback rules', () => {
  const rules = [
    { id: 1, is_active: 1, percent_bp: 50, min_amount: 0 },
    { id: 2, is_active: 1, category_id: 7, percent_bp: 100, min_amount: 0 },
    { id: 3, is_active: 1, service_id: 3, percent_bp: 200, cap: 1000, min_amount: 100_000 },
    { id: 4, is_active: 0, service_id: 3, percent_bp: 900, min_amount: 0 },
    { id: 5, is_active: 1, service_id: 3, percent_bp: 900, ends_at: '2020-01-01', min_amount: 0 },
  ];
  it('the most specific active rule wins', () => {
    expect(pickCashbackRule(rules, { serviceId: 3, categoryId: 7, total: 200_000 }).id).toBe(3);
    expect(pickCashbackRule(rules, { serviceId: 3, categoryId: 7, total: 50_000 }).id).toBe(2);
    expect(pickCashbackRule(rules, { serviceId: 9, categoryId: 8, total: 50_000 }).id).toBe(1);
    expect(pickCashbackRule([], { serviceId: 9, categoryId: 8, total: 50_000 })).toBeNull();
  });
  it('rounds down and applies the cap', () => {
    expect(cashbackAmount({ percent_bp: 150 }, 99_999)).toBe(1_499);
    expect(cashbackAmount({ percent_bp: 200, cap: 1000 }, 200_000)).toBe(1000);
    expect(cashbackAmount(null, 200_000)).toBe(0);
  });
});

describe('promo codes', () => {
  it('normalises codes and never discounts more than the order', () => {
    expect(normalizeCode('  save10 ')).toBe('SAVE10');
    expect(promoDiscount({ value_type: 'percent', value: 1000 }, 99_999)).toBe(9_999);
    expect(promoDiscount({ value_type: 'percent', value: 1000, max_discount: 500 }, 99_999)).toBe(
      500,
    );
    expect(promoDiscount({ value_type: 'flat', value: 50_000 }, 20_000)).toBe(20_000);
  });
});

describe('KYC name match', () => {
  const id = { firstName: 'ADA', middleName: 'CHIOMA', lastName: 'OKAFOR' };
  it('needs both account names among the ID names, any order and case', () => {
    expect(namesMatch({ first_name: 'Ada', last_name: 'Okafor' }, id)).toBe(true);
    expect(namesMatch({ first_name: 'Chioma', last_name: 'okafor' }, id)).toBe(true);
    expect(namesMatch({ first_name: 'Ada', last_name: 'Obi' }, id)).toBe(false);
  });
});

describe('upload type sniffing', () => {
  it('trusts magic bytes, not names', () => {
    const pad = (b) => Buffer.concat([b, Buffer.alloc(16)]);
    expect(sniff(pad(Buffer.from([0xff, 0xd8, 0xff, 0xe0])))?.mime).toBe('image/jpeg');
    expect(sniff(pad(Buffer.from('%PDF-1.7')))?.mime).toBe('application/pdf');
    expect(sniff(pad(Buffer.from('RIFF\0\0\0\0WEBPVP8 ')))?.mime).toBe('image/webp');
    expect(sniff(pad(Buffer.from('<svg xmlns=')))).toBeNull();
    expect(sniff(pad(Buffer.from('MZ\x90\0')))).toBeNull();
  });
});

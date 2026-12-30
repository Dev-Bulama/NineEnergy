import { describe, it, expect } from 'vitest';
import {
  lagosStamp,
  newRequestId,
  isValidRequestId,
  nairaToKobo,
  classify,
  extractReceipt,
  verifyInfo,
} from '../../src/vtpass/mapping.js';
import { parseProviderJson } from '../../src/vtpass/client.js';
import { quoteOrder, pickRule, unitPrice, applyRule } from '../../src/catalogue/pricing.js';
import { parseCsv, autoMap, normalizeStatus, rowFromSheet } from '../../src/vtpass/reconcile.js';

describe('request_id', () => {
  it('starts with the Africa/Lagos date-time (UTC+1) and is unique', () => {
    expect(lagosStamp(new Date('2026-12-31T23:30:00Z'))).toBe('202701010030');
    expect(lagosStamp(new Date('2026-06-01T08:05:00Z'))).toBe('202606010905');
    const a = newRequestId();
    const b = newRequestId();
    expect(a).toMatch(/^\d{12}[A-Za-z0-9]{12}$/);
    expect(a).not.toBe(b);
    expect(isValidRequestId(a)).toBe(true);
    expect(isValidRequestId('abc')).toBe(false);
  });
});

describe('response mapping', () => {
  const r = (code, status) => ({
    code,
    content: status ? { transactions: { status } } : {},
    response_description: 'X',
  });
  it.each([
    [r('000', 'delivered'), 'successful'],
    [r('000', 'pending'), 'pending'],
    [r('000', 'initiated'), 'pending'],
    [r('000', 'failed'), 'failed'],
    [r('000', 'reversed'), 'reversed'],
    [r('040', 'reversed'), 'reversed'],
    [r('099'), 'pending'],
    [r('089'), 'pending'],
    [r('083'), 'pending'],
    [r('014'), 'pending'],
    [r('016'), 'failed'],
    [r('018'), 'failed'],
    [r('091'), 'failed'],
    [r('015'), 'unknown_request'],
    [r('777'), 'pending'],
    [null, 'pending'],
  ])('%j → %s', (res, outcome) => expect(classify(res).outcome).toBe(outcome));

  it('converts naira to kobo without float drift', () => {
    expect(nairaToKobo('19.3')).toBe(1930);
    expect(nairaToKobo(1081.8199999998)).toBe(108182);
    expect(nairaToKobo('1,250.50')).toBe(125050);
    expect(nairaToKobo(null)).toBe(null);
    expect(nairaToKobo('abc')).toBe(null);
  });

  it('never rounds a 20-digit token sent as a bare JSON number', () => {
    const raw =
      '{"code":"000","mainToken":11786621902768210244,"purchased_code":"Token : 1178 6621 9027 6821 0244","units":79.9,"n":12}';
    const res = parseProviderJson(raw);
    expect(res.mainToken).toBe('11786621902768210244');
    expect(res.units).toBe(79.9); // ordinary numbers untouched
    expect(res.n).toBe(12);
    expect(extractReceipt(res).secrets.token).toBe('11786621902768210244');
    // Even if a rounded number slipped through, the text field wins over it.
    const rounded = extractReceipt({ ...res, mainToken: 11786621902768210000 });
    expect(rounded.secrets.token).toBe('11786621902768210244');
  });

  it('separates tokens and PINs from what we store in clear', () => {
    const { secrets, info, sanitized } = extractReceipt({
      code: '000',
      content: {
        transactions: {
          status: 'delivered',
          transactionId: '1741',
          commission: 16,
          total_amount: 1984,
        },
      },
      purchased_code: 'Token : 11786621902768210244',
      mainToken: '11786621902768210244',
      mainTokenUnits: 79.9,
    });
    expect(secrets).toEqual({ token: '11786621902768210244' });
    expect(info).toMatchObject({
      units: 79.9,
      providerTransactionId: '1741',
      commission: 1600,
      providerTotal: 198400,
    });
    expect(JSON.stringify(sanitized)).not.toContain('11786621902768210244');

    const waec = extractReceipt({
      code: '000',
      cards: [{ Serial: 'WRN1', Pin: '0987' }],
      purchased_code: 'Serial No:WRN1, pin: 0987',
    });
    expect(waec.secrets.cards).toEqual([{ serial: 'WRN1', pin: '0987' }]);
    expect(
      extractReceipt({ purchased_code: 'Token : 1234-5678-9012-3456-7890' }).secrets.token,
    ).toBe('12345678901234567890');
  });

  it('reads verification results', () => {
    expect(
      verifyInfo({
        code: '000',
        content: { Customer_Name: 'A', Min_Purchase_Amount: 12041.38, Renewal_Amount: 1850 },
      }),
    ).toMatchObject({ ok: true, customerName: 'A', minimumAmount: 1204138, renewalAmount: 185000 });
    expect(
      verifyInfo({ code: '000', content: { error: 'Invalid', WrongBillersCode: true } }).ok,
    ).toBe(false);
  });
});

describe('pricing engine', () => {
  const service = { id: 10, category_id: 2 };
  const variation = { id: 100, cost_price: 100_000, fixed_price: true, price_override: null };
  const rule = (o) => ({
    id: Math.random(),
    is_active: true,
    tier: null,
    cap: null,
    starts_at: null,
    ends_at: null,
    scope_id: null,
    ...o,
  });

  it('sells fixed plans at cost when there are no rules', () => {
    expect(quoteOrder({ service, variation, rules: [] })).toEqual({
      unitPrice: 100_000,
      amount: 100_000,
      fee: 0,
      discount: 0,
      total: 100_000,
    });
  });

  it('most specific rule wins, tier beats all-tiers, overrides beat markups', () => {
    const rules = [
      rule({ kind: 'markup', scope: 'global', value_type: 'percent', value: 500 }),
      rule({ kind: 'markup', scope: 'service', scope_id: 10, value_type: 'flat', value: 2_000 }),
      rule({
        kind: 'markup',
        scope: 'service',
        scope_id: 10,
        tier: 'agent',
        value_type: 'flat',
        value: 500,
      }),
    ];
    expect(unitPrice(variation, rules, { categoryId: 2, serviceId: 10, tier: 'customer' })).toBe(
      102_000,
    );
    expect(unitPrice(variation, rules, { categoryId: 2, serviceId: 10, tier: 'agent' })).toBe(
      100_500,
    );
    expect(unitPrice({ ...variation, id: 101 }, rules, { categoryId: 3, serviceId: 11 })).toBe(
      105_000,
    );
    expect(
      unitPrice({ ...variation, price_override: 99_000 }, rules, { categoryId: 2, serviceId: 10 }),
    ).toBe(99_000);
  });

  it('adds fees, takes discounts (capped), respects date windows', () => {
    const now = new Date('2026-12-21T12:00:00Z');
    const rules = [
      rule({ kind: 'fee', scope: 'category', scope_id: 2, value_type: 'flat', value: 10_000 }),
      rule({ kind: 'discount', scope: 'global', value_type: 'percent', value: 200, cap: 5_000 }),
      rule({
        kind: 'discount',
        scope: 'service',
        scope_id: 10,
        value_type: 'flat',
        value: 99_999,
        ends_at: '2026-12-01T00:00:00Z',
      }),
    ];
    expect(quoteOrder({ service, amount: 500_000, rules, now })).toEqual({
      unitPrice: null,
      amount: 500_000,
      fee: 10_000,
      discount: 5_000,
      total: 505_000,
    });
    expect(pickRule(rules, 'discount', { categoryId: 2, serviceId: 10, now }).value).toBe(200);
    expect(applyRule(0, rules[0])).toBe(0);
    expect(() => quoteOrder({ service, amount: 0, rules })).toThrow(RangeError);
  });

  it('multiplies fixed plans by quantity', () => {
    expect(quoteOrder({ service, variation, quantity: 3, rules: [] }).total).toBe(300_000);
  });
});

describe('VTpass export parsing', () => {
  it('parses quoted CSV and maps headers automatically', () => {
    const rows = parseCsv(
      '\uFEFFTransaction ID,Request ID,Product,Phone,Amount,Commission,Total Amount,Status,Date\r\n"171,1",2026122109001,"MTN ""VTU""",08011111111,"1,000",30,970,Delivered,21/12/2026 09:05\n',
    );
    expect(rows[1][0]).toBe('171,1');
    expect(rows[1][2]).toBe('MTN "VTU"');
    const mapping = autoMap(rows[0]);
    expect(mapping).toMatchObject({
      provider_transaction_id: 0,
      request_id: 1,
      product_name: 2,
      beneficiary: 3,
      amount: 4,
      commission: 5,
      total_charged: 6,
      status: 7,
      vtpass_date: 8,
    });
    const { row, errors } = rowFromSheet(rows[1], mapping, 2);
    expect(errors).toEqual([]);
    expect(row).toMatchObject({
      amount: 100_000,
      commission: 3_000,
      total_charged: 97_000,
      status: 'successful',
      dedupe_key: '171,1',
    });
    expect(row.vtpass_date.toISOString()).toBe('2026-12-21T08:05:00.000Z');
  });

  it('normalises statuses', () => {
    expect(
      ['Delivered', 'TRANSACTION SUCCESSFUL', 'Reversed', 'Failed', 'pending', '???'].map(
        normalizeStatus,
      ),
    ).toEqual(['successful', 'successful', 'reversed', 'failed', 'pending', null]);
  });
});

describe('vtpassRefusal', async () => {
  const { vtpassRefusal } = await import('../../src/vtpass/client.js');
  it('explains account refusals in words an admin can act on', () => {
    expect(vtpassRefusal({ code: '027' }, 'x').message).toMatch(/IP address: it isn’t whitelisted/);
    expect(vtpassRefusal({ code: 23 }, 'x')).toMatchObject({ code: '023' });
    expect(vtpassRefusal({ code: '023' }, 'x').message).toMatch(/API access/);
  });
  it('passes on what VTpass said, or falls back', () => {
    expect(vtpassRefusal({ code: '099', response_description: 'NOT ALLOWED' }, 'x').message).toBe(
      'VTpass said: NOT ALLOWED (code 099)',
    );
    expect(vtpassRefusal({}, 'Could not read the VTpass balance.').message).toBe(
      'Could not read the VTpass balance.',
    );
  });
});

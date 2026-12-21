import { describe, it, expect } from 'vitest';
import { normalizeNgPhone, maskPhone, maskEmail, formatNgPhone } from '../src/phone.js';
import { signupSchema, pinSchema, passwordSchema, loginSchema } from '../src/schemas/auth.js';

describe('normalizeNgPhone', () => {
  it.each([
    ['08012345678', '+2348012345678'],
    ['8012345678', '+2348012345678'],
    ['2348012345678', '+2348012345678'],
    ['+234 801 234 5678', '+2348012345678'],
    ['0703-123-4567', '+2347031234567'],
    ['09012345678', '+2349012345678'],
  ])('%s → %s', (input, out) => expect(normalizeNgPhone(input)).toBe(out));

  it.each(['', '0801234567', '080123456789', '06012345678', '+14155550100', 'abc', null])(
    'rejects %s',
    (input) => expect(normalizeNgPhone(input)).toBeNull(),
  );

  it('formats and masks', () => {
    expect(formatNgPhone('+2348012345678')).toBe('0801 234 5678');
    expect(maskPhone('+2348012345678')).toBe('0801 *** **78');
    expect(maskEmail('jane@example.com')).toBe('j***@example.com');
  });
});

describe('auth schemas', () => {
  const ok = {
    firstName: 'Ada',
    lastName: "O'Neil",
    email: ' Ada@Example.COM ',
    phone: '0801 234 5678',
    password: 'secret123',
    acceptTerms: true,
  };
  it('normalises signup input', () => {
    const r = signupSchema.parse(ok);
    expect(r.email).toBe('ada@example.com');
    expect(r.phone).toBe('+2348012345678');
  });
  it('requires accepting terms and a strong-enough password', () => {
    expect(signupSchema.safeParse({ ...ok, acceptTerms: false }).success).toBe(false);
    expect(passwordSchema.safeParse('password').success).toBe(false);
    expect(passwordSchema.safeParse('12345678').success).toBe(false);
    expect(passwordSchema.safeParse('x'.repeat(129) + '1').success).toBe(false);
  });
  it('rejects predictable PINs', () => {
    for (const p of ['1111', '1234', '123', 'abcd'])
      expect(pinSchema.safeParse(p).success).toBe(false);
    expect(pinSchema.safeParse('2580').success).toBe(true);
  });
  it('defaults remember to true', () => {
    expect(loginSchema.parse({ identifier: 'a@b.co', password: 'x' }).remember).toBe(true);
  });
});

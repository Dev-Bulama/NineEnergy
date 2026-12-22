import { describe, it, expect } from 'vitest';
import { translate } from './i18n.jsx';
import { readConsent } from './consent.js';

describe('translate', () => {
  const dict = { hi: 'Hello {name}', n: '{count, plural, one {# point} other {# points}}' };
  it('fills placeholders and plurals', () => {
    expect(translate(dict, 'hi', { name: 'Ada' })).toBe('Hello Ada');
    expect(translate(dict, 'n', { count: 1 })).toBe('1 point');
    expect(translate(dict, 'n', { count: 250 })).toBe('250 points');
  });
  it('falls back to English, then the key; leaves unknown placeholders visible', () => {
    expect(translate({}, 'consent.all')).toBe('Accept all');
    expect(translate({}, 'missing.key')).toBe('missing.key');
    expect(translate(dict, 'hi')).toBe('Hello {name}');
  });
});

describe('readConsent', () => {
  it('reads only valid choices from the cookie', () => {
    expect(readConsent('a=1; nine_consent=all')).toBe('all');
    expect(readConsent('nine_consent=essential')).toBe('essential');
    expect(readConsent('nine_consent=yes')).toBeNull();
    expect(readConsent('xnine_consent=all')).toBeNull();
    expect(readConsent('')).toBeNull();
  });
});

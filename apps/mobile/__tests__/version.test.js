import { compareVersions, isBelow } from '../src/lib/version';

test('compares dotted versions numerically', () => {
  expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
  expect(compareVersions('1.2', '1.2.0')).toBe(0);
  expect(compareVersions('1.10.0', '1.9.9')).toBe(1);
  expect(compareVersions('0.9.9', '1.0.0')).toBe(-1);
});

test('isBelow ignores a missing minimum', () => {
  expect(isBelow('1.0.0', undefined)).toBe(false);
  expect(isBelow('1.0.0', '1.0.1')).toBe(true);
  expect(isBelow('2.0.0', '1.0.1')).toBe(false);
});

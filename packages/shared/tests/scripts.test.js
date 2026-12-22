import { describe, it, expect } from 'vitest';
import { scriptSurface, isScriptFree } from '../src/scripts.js';

describe('where admin scripts may run', () => {
  it('maps pages to surfaces', () => {
    expect(scriptSurface('/')).toBe('public');
    expect(scriptSurface('/faqs')).toBe('public');
    expect(scriptSurface('/app')).toBe('app');
    expect(scriptSurface('/app/services')).toBe('app');
    expect(scriptSurface('/app/transactions')).toBe('app'); // the list, not a receipt
    expect(scriptSurface('/admin')).toBe('admin');
    expect(scriptSurface('/admin/content')).toBe('admin');
    expect(scriptSurface('/application')).toBe('public');
  });

  it('keeps sign-in, payment, PIN, receipt and ID pages script-free', () => {
    for (const p of [
      '/login',
      '/signup',
      '/verify',
      '/forgot-password',
      '/reset-password',
      '/admin/login',
      '/app/buy/airtime',
      '/app/buy/electricity-bill',
      '/app/wallet',
      '/app/wallet/callback',
      '/app/scheduled',
      '/app/transactions/NE-1',
      '/app/settings/security',
      '/app/settings/verification',
      '/admin/users/abc',
      '/admin/transactions/NE-1',
      '/preview/banner',
    ]) {
      expect(isScriptFree(p), p).toBe(true);
      expect(scriptSurface(p), p).toBeNull();
    }
    expect(isScriptFree('/app/settings/profile')).toBe(false);
  });
});

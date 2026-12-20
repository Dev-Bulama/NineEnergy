import { describe, it, expect } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { seedInitialData } from './initialData.js';

describe('seedInitialData', () => {
  it('seeds query cache from the embedded data block and removes it', () => {
    document.body.innerHTML =
      '<script id="__NINE_DATA__" type="application/json">{"bootstrap":{"contentVersion":3},"blocks:landing":{"hero":{"style":"B"}},"page:about":{"title":"About"}}</script>';
    const qc = new QueryClient();
    expect(seedInitialData(qc)).toBe(3);
    expect(qc.getQueryData(['bootstrap'])).toEqual({ contentVersion: 3 });
    expect(qc.getQueryData(['blocks', 'landing']).hero.style).toBe('B');
    expect(qc.getQueryData(['page', 'about']).title).toBe('About');
    expect(document.getElementById('__NINE_DATA__')).toBeNull();
  });

  it('ignores missing or malformed blocks', () => {
    document.body.innerHTML = '<script id="__NINE_DATA__" type="application/json">{bad</script>';
    expect(seedInitialData(new QueryClient())).toBe(0);
    document.body.innerHTML = '';
    expect(seedInitialData(new QueryClient())).toBe(0);
  });
});

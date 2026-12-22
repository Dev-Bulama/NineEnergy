import crypto from 'node:crypto';
import { describe, it, expect } from 'vitest';
import {
  analyseCode,
  normaliseDomain,
  cspAdditions,
  pageInjection,
  scriptsFor,
  normaliseReport,
} from '../../src/content/scripts.js';

const sha = (s) => `'sha256-${crypto.createHash('sha256').update(s).digest('base64')}'`;

describe('pasted script analysis', () => {
  it('hashes inline code and collects the origins it loads from', () => {
    const code = `<!-- GA -->
<script async src="https://www.googletagmanager.com/gtag/js?id=G-1"></script>
<script>
  window.dataLayer = window.dataLayer || [];
</script>
<script type="application/ld+json">{"a":1}</script>
<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-1"></iframe></noscript>
<img src='https://px.example.com/p.gif' alt="">
<link rel="stylesheet" href="https://cdn.example.com/w.css">
<link rel="preconnect" href="https://ignored.example.com">
<script src="/local.js"></script>`;
    const a = analyseCode(code);
    expect(a.errors).toEqual([]);
    expect(a.inline).toBe(1); // JSON-LD isn't code
    expect(a.hashes).toEqual([sha('\n  window.dataLayer = window.dataLayer || [];\n')]);
    expect(a.sources).toEqual({
      script: ['https://www.googletagmanager.com'],
      frame: ['https://www.googletagmanager.com'],
      img: ['https://px.example.com'],
      style: ['https://cdn.example.com'],
    });
  });

  it('refuses what the policy would block or what would break the page', () => {
    const err = (code) => analyseCode(code).errors.join(' ');
    expect(err('console.log(1)')).toMatch(/<script> tags/);
    expect(err('<script>a()')).toMatch(/matching/);
    expect(err('<script src="http://x.io/a.js"></script>')).toMatch(/https/);
    expect(err('<button onclick="x()">Hi</button>')).toMatch(/event handlers/);
    expect(err('<a href="javascript:alert(1)">x</a>')).toMatch(/javascript:/);
    expect(err('<head><script></script></head>')).toMatch(/whole page/);
  });

  it('tidies allow-list entries', () => {
    expect(normaliseDomain(' Embed.Tawk.to/ ')).toBe('https://embed.tawk.to');
    expect(normaliseDomain('wss://*.tawk.to')).toBe('wss://*.tawk.to');
  });
});

describe('page policy and injection', () => {
  const s = (over) => ({
    id: 'a',
    kind: 'other',
    code: '<script>x()</script>',
    position: 'body',
    surfaces: { public: true },
    domains: ['https://api.x.io'],
    hashes: [sha('x()')],
    sources: { script: ['https://cdn.x.io'], frame: [], img: [], style: [] },
    version: 'a:1',
    ...over,
  });

  it('allows exactly the scripts on the page', () => {
    const c = cspAdditions([s(), s({ id: 'b', version: 'b:1' })]);
    expect(c.script).toEqual([sha('x()'), 'https://cdn.x.io', 'https://api.x.io']);
    // The script's own server may also be called (https and wss), framed, and load assets.
    expect(c.connect).toEqual(['https://cdn.x.io', 'wss://cdn.x.io', 'https://api.x.io']);
    expect(c.frame).toEqual(['https://cdn.x.io', 'https://api.x.io']);
    expect(c.font).toEqual(['https://cdn.x.io', 'https://api.x.io']);
    expect(cspAdditions([]).script).toEqual([]);
  });

  it('only the chatbot reaches the mobile chat page', () => {
    const list = [
      s({ surfaces: { mobile: true } }),
      s({ id: 'c', kind: 'chatbot', surfaces: { mobile: true } }),
    ];
    expect(scriptsFor(list, 'mobile').map((x) => x.id)).toEqual(['c']);
    expect(scriptsFor(list, null)).toEqual([]);
  });

  it('writes nothing when there are no scripts at all', () => {
    expect(pageInjection([], [], 'public')).toEqual({ head: '', body: '' });
    const one = s();
    const out = pageInjection([one], [one], 'public');
    expect(out.head).toMatch(/<meta name="nine-scripts"/);
    expect(out.body).toContain('<script>x()</script>');
  });
});

describe('security policy reports', () => {
  it('keeps only the origin and the page path', () => {
    expect(
      normaliseReport({
        'csp-report': {
          'document-uri': 'https://nine.test/app/services?ref=1',
          'blocked-uri': 'https://cdn.x.io/a.js?token=secret',
          'violated-directive': 'script-src-elem',
        },
      }),
    ).toEqual({ directive: 'script-src-elem', blocked: 'https://cdn.x.io', page: '/app/services' });
    expect(
      normaliseReport({
        'csp-report': {
          'document-uri': 'https://n.test/',
          'blocked-uri': 'moz-extension://x',
          'effective-directive': 'script-src',
        },
      }),
    ).toBeNull();
    expect(normaliseReport('junk')).toBeNull();
  });
});

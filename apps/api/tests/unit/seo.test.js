import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHtmlRenderer, buildRobots, baseUrl } from '../../src/services/seo.js';
import { parseJson } from '../../src/lib/json.js';

describe('parseJson', () => {
  it('parses JSON text (MariaDB / jsonStrings) and passes objects through', () => {
    expect(parseJson('"The Nine Energy"')).toBe('The Nine Energy');
    expect(parseJson('{"a":1}')).toEqual({ a: 1 });
    expect(parseJson({ a: 1 })).toEqual({ a: 1 });
    expect(parseJson(null, 'x')).toBe('x');
    expect(parseJson('not json', [])).toEqual([]);
  });
});

describe('seo helpers', () => {
  it('baseUrl strips trailing slashes', () => {
    expect(baseUrl('https://thenineenergy.com///')).toBe('https://thenineenergy.com');
  });

  it('robots disallows private areas and points to the sitemap', () => {
    const txt = buildRobots('https://x.ng/');
    expect(txt).toContain('Disallow: /admin');
    expect(txt).toContain('Disallow: /app');
    expect(txt).toContain('Sitemap: https://x.ng/sitemap.xml');
  });

  it('renderer replaces the seo block, escapes values and re-reads changed builds', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seo-'));
    const file = path.join(dir, 'index.html');
    fs.writeFileSync(
      file,
      '<head><!--seo:start--><title>old</title><!--seo:end--></head><script src="/a.js">',
    );
    const render = createHtmlRenderer(file, { appUrl: 'https://x.ng' });
    const html = render({
      title: 'A & "B"',
      description: '<d>',
      image: '/i.png',
      robots: 'index,follow',
      path: '/faqs',
    });
    expect(html).toContain('<title>A &amp; &quot;B&quot;</title>');
    expect(html).toContain('content="&lt;d&gt;"');
    expect(html).toContain('href="https://x.ng/faqs"');
    expect(html).toContain('content="https://x.ng/i.png"');
    expect(html).not.toContain('old');

    const later = new Date(Date.now() + 5000);
    fs.writeFileSync(file, '<head><!--seo:start--><!--seo:end--></head><script src="/b.js">');
    fs.utimesSync(file, later, later);
    expect(
      render({ title: 't', description: '', image: '/i.png', robots: 'x', path: '/' }),
    ).toContain('/b.js');
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('safeJson', async () => {
  const { safeJson } = await import('../../src/services/seo.js');
  it('cannot break out of a script data block', () => {
    const out = safeJson({ x: '</script><script>alert(1)</script>' });
    expect(out).not.toContain('</script>');
    expect(JSON.parse(out).x).toBe('</script><script>alert(1)</script>');
  });
});

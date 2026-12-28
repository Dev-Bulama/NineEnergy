import { describe, expect, it } from 'vitest';
import { inlineParts, postBlocks, readingMinutes } from './blog.js';

describe('postBlocks', () => {
  it('turns the post text into headings, paragraphs, lists, notes and pictures', () => {
    const text = [
      '## Save on power',
      'Line one',
      'continues here.',
      '',
      '- LED bulbs',
      '- Unplug chargers',
      '1. Open the app',
      '2. Buy units',
      '> Good to know',
      '> it also works offline.',
      '![A meter](/media/banners/abc/1600.webp)',
      '### Small heading',
    ].join('\n');
    expect(postBlocks(text)).toEqual([
      { type: 'h2', text: 'Save on power' },
      { type: 'p', text: 'Line one continues here.' },
      { type: 'ul', items: ['LED bulbs', 'Unplug chargers'] },
      { type: 'ol', items: ['Open the app', 'Buy units'] },
      { type: 'note', text: 'Good to know it also works offline.' },
      { type: 'img', alt: 'A meter', src: '/media/banners/abc/1600.webp' },
      { type: 'h3', text: 'Small heading' },
    ]);
  });

  it('shows pictures from other sites as plain text, never as images', () => {
    expect(postBlocks('![x](https://evil.example/a.png)')[0].type).toBe('p');
  });
});

describe('inlineParts', () => {
  it('finds bold words and safe links', () => {
    expect(inlineParts('Read **this** and [our FAQs](/faqs) or [mail](mailto:a@b.co).')).toEqual([
      { text: 'Read ' },
      { bold: 'this' },
      { text: ' and ' },
      { link: 'our FAQs', href: '/faqs' },
      { text: ' or ' },
      { link: 'mail', href: 'mailto:a@b.co' },
      { text: '.' },
    ]);
  });

  it('leaves javascript: links as text', () => {
    expect(inlineParts('[x](javascript:alert(1))')).toEqual([{ text: '[x](javascript:alert(1))' }]);
  });
});

it('estimates reading time', () => {
  expect(readingMinutes('word '.repeat(450))).toBe(2);
  expect(readingMinutes('')).toBe(1);
});

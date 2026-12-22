import { describe, it, expect } from 'vitest';
import { descriptionBlocks, applyHref, formatDay } from './careers.js';

describe('careers helpers', () => {
  it('turns plain text into paragraphs and lists', () => {
    expect(
      descriptionBlocks('Intro line one\nline two.\n\nWhat you will do:\n- Lead\n* Ship\n\nThanks'),
    ).toEqual([
      { type: 'p', text: 'Intro line one line two.' },
      { type: 'p', text: 'What you will do:' },
      { type: 'ul', items: ['Lead', 'Ship'] },
      { type: 'p', text: 'Thanks' },
    ]);
  });

  it('applies by link first, else by email with the role in the subject', () => {
    expect(applyHref({ title: 'A', applyUrl: 'https://x.test/a', applyEmail: 'j@x.test' })).toBe(
      'https://x.test/a',
    );
    expect(applyHref({ title: 'Support Lead', applyUrl: null, applyEmail: 'j@x.test' })).toBe(
      'mailto:j@x.test?subject=Application%3A%20Support%20Lead',
    );
  });

  it('formats a date without shifting the day', () => {
    expect(formatDay('2027-01-31')).toBe('31 January 2027');
  });
});

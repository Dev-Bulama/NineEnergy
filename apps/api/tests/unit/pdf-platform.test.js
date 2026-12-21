import { describe, it, expect } from 'vitest';
import { toPdf, winAnsi, pdfText, textWidth } from '../../src/lib/pdf.js';
import { compareVersions } from '../../src/middleware/platform.js';

describe('pdf writer', () => {
  it('maps text to WinAnsi without losing Nigerian names', () => {
    expect(winAnsi('₦1,000')).toBe('NGN 1,000');
    expect(winAnsi('Ọláṣẹ́gun Adébáyọ̀')).toBe('Olásegun Adébáyo');
    expect(winAnsi('“A” – B…')).toBe('"A" - B...');
    expect(winAnsi('漢')).toBe('?');
    expect(pdfText('a (b) \\ c')).toBe('a \\(b\\) \\\\ c');
  });

  it('measures what is drawn', () => {
    expect(textWidth('₦1', 10)).toBe(textWidth('NGN 1', 10));
  });

  it('writes a valid multi-page PDF with an xref table', () => {
    const rows = Array.from({ length: 70 }, (_, i) => [String(i), `Row ${i}`]);
    const buf = toPdf({
      title: 'T',
      sections: [{ heading: 'H', columns: [{ label: 'A' }, { label: 'B' }], rows }],
    });
    const s = buf.toString('latin1');
    expect(s.startsWith('%PDF-1.4')).toBe(true);
    expect(s.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(s).toMatch(/\/Count 3 /);
    const xref = Number(/startxref\n(\d+)/.exec(s)[1]);
    expect(s.slice(xref, xref + 4)).toBe('xref');
  });
});

describe('app version compare', () => {
  it('compares numerically, not as strings', () => {
    expect(compareVersions('1.10.0', '1.9.9')).toBe(1);
    expect(compareVersions('1.2', '1.2.0')).toBe(0);
    expect(compareVersions('0.9.0', '1.0.0')).toBe(-1);
  });
});

import { describe, it, expect } from 'vitest';
import zlib from 'node:zlib';
import { csvCell, toCsv } from '../../src/lib/csv.js';
import { toXlsx } from '../../src/lib/xlsx.js';

describe('CSV export', () => {
  it('quotes, escapes and neutralises formulas', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvCell('-12.50')).toBe('-12.50');
    expect(csvCell(null)).toBe('');
    expect(toCsv(['A', 'B'], [[1, 'x']])).toBe('A,B\r\n1,x\r\n');
  });
});

describe('XLSX export', () => {
  it('writes a valid ZIP with the sheet data', () => {
    const buf = toXlsx('Sheet', ['Name', 'Amount'], [['Ada & Co <x>', 12.5]]);
    expect(buf.subarray(0, 4).toString('hex')).toBe('504b0304');
    // Walk the local file headers and inflate the worksheet.
    let off = 0;
    const files = {};
    while (buf.readUInt32LE(off) === 0x04034b50) {
      const size = buf.readUInt32LE(off + 18);
      const nameLen = buf.readUInt16LE(off + 26);
      const name = buf.subarray(off + 30, off + 30 + nameLen).toString();
      const data = buf.subarray(off + 30 + nameLen, off + 30 + nameLen + size);
      files[name] = zlib.inflateRawSync(data).toString();
      off += 30 + nameLen + size;
    }
    expect(Object.keys(files)).toContain('xl/worksheets/sheet1.xml');
    const sheet = files['xl/worksheets/sheet1.xml'];
    expect(sheet).toContain('Ada &amp; Co &lt;x&gt;');
    expect(sheet).toContain('<v>12.5</v>');
  });
});

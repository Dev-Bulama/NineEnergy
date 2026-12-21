/**
 * Tiny dependency-free PDF writer for tabular reports: A4 landscape, Helvetica (a standard
 * PDF font, so nothing is embedded), title, subtitle and one or more tables with automatic
 * page breaks. Text is WinAnsi; characters outside it are replaced (₦ becomes "NGN ").
 */

const W = 842;
const H = 595;
const M = 36;
const ROW = 16;

// Helvetica advance widths (per 1000 em) for the characters that matter for alignment.
const WIDTH = { ' ': 278, ',': 278, '.': 278, '-': 333, '%': 889, '(': 333, ')': 333, ':': 278 };
function charWidth(c) {
  if (WIDTH[c]) return WIDTH[c];
  if (/[0-9]/.test(c)) return 556;
  if (/[A-Z]/.test(c)) return c === 'I' ? 278 : c === 'M' || c === 'W' ? 833 : 722;
  if (/[ijlft]/.test(c)) return 250;
  if (/[mw]/.test(c)) return 833;
  return 520;
}
export const textWidth = (s, size) =>
  [...winAnsi(s)].reduce((w, c) => w + charWidth(c), 0) * (size / 1000);

/** Escape PDF string delimiters in WinAnsi-safe text. */
export const pdfText = (s) => winAnsi(s).replace(/[\\()]/g, (c) => `\\${c}`);

/** Map to WinAnsi-safe text (what is actually drawn, so widths are measured on it). */
export function winAnsi(s) {
  return (
    String(s ?? '')
      .replace(/₦/g, 'NGN ')
      .replace(/[‘’]/g, "'")
      .replace(/[“”]/g, '"')
      .replace(/[–—]/g, '-')
      .replace(/…/g, '...')
      .replace(/·/g, '-')
      // Letters outside WinAnsi (e.g. Yoruba Ọ, ẹ, ṣ) lose their marks rather than becoming "?".
      .replace(/[^\x20-\x7e\xa0-\xff]/g, (c) => {
        const base = c.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
        return /^[\x20-\x7e\xa0-\xff]*$/.test(base) ? base : '?';
      })
  );
}

function fit(s, size, max) {
  let t = String(s ?? '');
  if (textWidth(t, size) <= max) return t;
  while (t.length > 1 && textWidth(`${t}...`, size) > max) t = t.slice(0, -1);
  return `${t}...`;
}

/**
 * @param {{ title: string, subtitle?: string, footer?: string,
 *   sections: { heading?: string, columns: { label: string, align?: 'left'|'right' }[],
 *   rows: string[][], totals?: string[] }[] }} doc
 * @returns {Buffer}
 */
export function toPdf({ title, subtitle, footer, sections }) {
  const pages = [];
  let ops = [];
  let y = H - M;
  const text = (x, yy, s, { size = 9, bold = false, gray = false } = {}) => {
    ops.push(
      `BT /${bold ? 'F2' : 'F1'} ${size} Tf ${gray ? '0.4 0.4 0.4 rg' : '0 0 0 rg'} ${x.toFixed(1)} ${yy.toFixed(1)} Td (${pdfText(s)}) Tj ET`,
    );
  };
  const line = (yy, g = 0.8) =>
    ops.push(`${g} ${g} ${g} RG 0.5 w ${M} ${yy.toFixed(1)} m ${W - M} ${yy.toFixed(1)} l S`);
  const newPage = () => {
    if (ops.length) pages.push(ops);
    ops = [];
    y = H - M;
  };
  const ensure = (h) => {
    if (y - h < M + 20) newPage();
  };

  text(M, y - 14, title, { size: 16, bold: true });
  y -= 22;
  if (subtitle) {
    text(M, y - 10, subtitle, { size: 10, gray: true });
    y -= 18;
  }
  for (const sec of sections) {
    const cols = sec.columns;
    const avail = W - 2 * M;
    // Width per column from its widest cell (sampled), scaled to the page.
    const sample = [cols.map((c) => c.label), ...sec.rows.slice(0, 200), sec.totals || []];
    const want = cols.map((_, i) =>
      Math.max(40, ...sample.map((r) => textWidth(r[i] ?? '', 8.5) + 12)),
    );
    const scale = Math.min(1, avail / want.reduce((a, b) => a + b, 0));
    const widths = want.map((w) => w * scale);
    const xs = widths.reduce((acc, w, i) => [...acc, acc[i] + w], [M]);
    const cell = (row, yy, opts) =>
      cols.forEach((c, i) => {
        const v = fit(row[i] ?? '', opts.size || 8.5, widths[i] - 10);
        const x = c.align === 'right' ? xs[i + 1] - 6 - textWidth(v, opts.size || 8.5) : xs[i] + 4;
        text(x, yy, v, { size: 8.5, ...opts });
      });
    const header = () => {
      cell(
        cols.map((c) => c.label),
        y - 11,
        { bold: true },
      );
      y -= ROW;
      line(y + 2, 0.3);
    };
    ensure(ROW * 4);
    y -= 8;
    if (sec.heading) {
      text(M, y - 12, sec.heading, { size: 12, bold: true });
      y -= 20;
    }
    header();
    if (!sec.rows.length) {
      text(M + 4, y - 11, 'No data for this period.', { gray: true });
      y -= ROW;
    }
    for (const r of sec.rows) {
      if (y - ROW < M + 20) {
        newPage();
        header();
      }
      cell(r, y - 11, {});
      y -= ROW;
      line(y + 3);
    }
    if (sec.totals) {
      ensure(ROW);
      cell(sec.totals, y - 11, { bold: true });
      y -= ROW;
    }
  }
  pages.push(ops);

  // Assemble objects: 1 catalog, 2 pages, 3 F1, 4 F2, then page/content pairs.
  const objs = [];
  const n = pages.length;
  const pageIds = pages.map((_, i) => 5 + i * 2);
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objs[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${n} >>`;
  objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objs[4] =
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  pages.forEach((p, i) => {
    const foot = [
      `BT /F1 8 Tf 0.4 0.4 0.4 rg ${M} 20 Td (${pdfText(footer || '')}) Tj ET`,
      `BT /F1 8 Tf 0.4 0.4 0.4 rg ${W - M - 60} 20 Td (${pdfText(`Page ${i + 1} of ${n}`)}) Tj ET`,
    ];
    const stream = [...p, ...foot].join('\n');
    objs[pageIds[i]] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageIds[i] + 1} 0 R >>`;
    objs[pageIds[i] + 1] =
      `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`;
  });
  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const offsets = [];
  for (let i = 1; i < objs.length; i++) {
    offsets[i] = Buffer.byteLength(out, 'latin1');
    out += `${i} 0 obj\n${objs[i]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < objs.length; i++) out += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

export function sendPdf(res, filename, doc) {
  const buf = toPdf(doc);
  res
    .set('Content-Type', 'application/pdf')
    .set('Content-Disposition', `attachment; filename="${filename}"`)
    .set('Cache-Control', 'no-store')
    .send(buf);
}

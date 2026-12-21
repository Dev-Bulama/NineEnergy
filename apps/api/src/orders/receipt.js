import PDFDocument from 'pdfkit';
import { APP_NAME, formatNaira } from '@nine/shared';

const lagos = (d) =>
  new Date(d).toLocaleString('en-NG', {
    timeZone: 'Africa/Lagos',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

/** One-page PDF receipt for an order (serialized with secrets, for its owner only). */
export function receiptPdf(r) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A5',
      margin: 36,
      info: { Title: `${APP_NAME} receipt ${r.reference}`, Author: APP_NAME },
    });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const naira = (k) => `NGN ${formatNaira(k, { symbol: false })}`;
    const yellow = '#FBBC04';
    const w = doc.page.width;
    doc.rect(0, 0, w, 80).fill('#050505');
    doc
      .fillColor('#FFFFFF')
      .font('Helvetica-Bold')
      .fontSize(16)
      .text('THE NINE ', 36, 28, { continued: true })
      .fillColor(yellow)
      .text('ENERGY');
    doc.fillColor('#A3A3A3').font('Helvetica').fontSize(9).text('Payment receipt', 36, 50);

    const statusColor =
      { successful: '#16A34A', failed: '#DC2626', reversed: '#6B7280' }[r.status] || '#D97706';
    doc
      .fillColor(statusColor)
      .font('Helvetica-Bold')
      .fontSize(12)
      .text(r.statusLabel.toUpperCase(), 36, 100);
    doc.fillColor('#111111').fontSize(22).text(naira(r.total), 36, 118);

    let y = 160;
    const row = (label, value, opts = {}) => {
      if (value == null || value === '') return;
      doc.font('Helvetica').fontSize(9).fillColor('#6B7280').text(label, 36, y, { width: 120 });
      doc
        .font(opts.bold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(opts.size || 10)
        .fillColor('#111111')
        .text(String(value), 160, y, { width: w - 196, align: 'right' });
      y = doc.y + 8;
    };
    row('Service', r.service.name);
    row('Plan', r.variation);
    row('Beneficiary', r.beneficiary);
    row('Customer', r.customerName);
    row('Address', r.customerAddress);
    if (r.secrets?.token)
      row('Token', r.secrets.token.replace(/(\d{4})(?=\d)/g, '$1 '), { bold: true, size: 13 });
    if (r.units != null) row('Units', r.units);
    for (const [i, c] of (r.secrets?.cards || []).entries())
      row(`PIN ${i + 1}`, `${c.pin}${c.serial ? `  (Serial ${c.serial})` : ''}`, { bold: true });
    if (r.secrets?.code && !r.secrets.token) row('Code', r.secrets.code, { bold: true });
    row('Amount', naira(r.amount));
    if (r.fee) row('Convenience fee', naira(r.fee));
    if (r.discount) row('Discount', `− ${naira(r.discount)}`);
    row('Total paid', naira(r.total), { bold: true });
    row('Reference', r.reference);
    row('Date', `${lagos(r.createdAt)} (Lagos)`);
    doc
      .moveTo(36, y + 6)
      .lineTo(w - 36, y + 6)
      .strokeColor('#E5E5E5')
      .stroke();
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor('#6B7280')
      .text(
        `${APP_NAME} · Oil • Gas • Electricity · Keep this receipt for your records.`,
        36,
        y + 16,
        { width: w - 72, align: 'center' },
      );
    doc.end();
  });
}

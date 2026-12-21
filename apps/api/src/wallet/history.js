import PDFDocument from 'pdfkit';
import { formatNaira, APP_NAME, TIMEZONE } from '@nine/shared';

const TYPE_LABEL = {
  funding: 'Wallet funding',
  purchase: 'Purchase',
  refund: 'Refund',
  manual_credit: 'Credit adjustment',
  manual_debit: 'Debit adjustment',
  reversal: 'Reversal',
  bonus: 'Bonus',
  fee: 'Fee',
};

/** Ledger lines for a user's wallet, newest first, with filters and cursor-less paging. */
export async function walletHistory(db, userId, { type, from, to, page = 1, pageSize = 20 } = {}) {
  const wallet = await db('wallets').where({ user_id: userId }).first();
  if (!wallet) return { items: [], total: 0, page, pageSize };
  const q = db('ledger_entries as e')
    .join('ledger_transactions as t', 't.id', 'e.ledger_transaction_id')
    .where('e.account_id', wallet.account_id);
  if (type) q.where('t.type', type);
  if (from) q.where('e.created_at', '>=', from);
  if (to) q.where('e.created_at', '<', to);
  const [{ n }] = await q.clone().count({ n: '*' });
  const rows = await q
    .orderBy('e.id', 'desc')
    .limit(pageSize)
    .offset((page - 1) * pageSize)
    .select(
      'e.id',
      'e.amount',
      'e.balance_after',
      'e.created_at',
      't.reference',
      't.type',
      't.description',
    );
  return {
    items: rows.map((r) => ({
      id: Number(r.id),
      reference: r.reference,
      type: r.type,
      label: TYPE_LABEL[r.type] || r.type,
      description: r.description,
      amount: Number(r.amount),
      direction: Number(r.amount) >= 0 ? 'credit' : 'debit',
      balanceAfter: Number(r.balance_after),
      createdAt: r.created_at,
    })),
    total: Number(n),
    page,
    pageSize,
  };
}

const lagos = (d) =>
  new Date(d).toLocaleString('en-NG', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

/** Everything in the range, oldest first, plus opening/closing balances. */
export async function statementData(db, userId, { from, to }) {
  const wallet = await db('wallets').where({ user_id: userId }).first();
  const base = db('ledger_entries as e')
    .join('ledger_transactions as t', 't.id', 'e.ledger_transaction_id')
    .where('e.account_id', wallet.account_id);
  const opening = await base
    .clone()
    .where('e.created_at', '<', from)
    .orderBy('e.id', 'desc')
    .first('e.balance_after');
  const rows = await base
    .clone()
    .where('e.created_at', '>=', from)
    .where('e.created_at', '<', to)
    .orderBy('e.id', 'asc')
    .select(
      'e.amount',
      'e.balance_after',
      'e.created_at',
      't.reference',
      't.type',
      't.description',
    );
  const openingBalance = Number(opening?.balance_after || 0);
  const closingBalance = rows.length ? Number(rows.at(-1).balance_after) : openingBalance;
  const credits = rows
    .filter((r) => Number(r.amount) > 0)
    .reduce((s, r) => s + Number(r.amount), 0);
  const debits = rows.filter((r) => Number(r.amount) < 0).reduce((s, r) => s - Number(r.amount), 0);
  return { rows, openingBalance, closingBalance, credits, debits };
}

const csvCell = (v) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // spreadsheet formula injection guard
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function statementCsv(data) {
  const lines = [
    [
      'Date (Lagos)',
      'Reference',
      'Type',
      'Description',
      'Credit (NGN)',
      'Debit (NGN)',
      'Balance (NGN)',
    ],
  ];
  const n = (k) => formatNaira(k, { symbol: false });
  for (const r of data.rows) {
    const amt = Number(r.amount);
    lines.push([
      lagos(r.created_at),
      r.reference,
      TYPE_LABEL[r.type] || r.type,
      r.description,
      amt > 0 ? n(amt) : '',
      amt < 0 ? n(-amt) : '',
      n(r.balance_after),
    ]);
  }
  lines.push([]);
  lines.push(['Opening balance', '', '', '', '', '', n(data.openingBalance)]);
  lines.push(['Total credits', '', '', '', n(data.credits), '', '']);
  lines.push(['Total debits', '', '', '', '', n(data.debits), '']);
  lines.push(['Closing balance', '', '', '', '', '', n(data.closingBalance)]);
  return '\uFEFF' + lines.map((l) => l.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** Branded PDF statement (pdfkit, pure JS). Returns a Buffer. */
export function statementPdf(data, { user, from, to }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 40,
      info: { Title: `${APP_NAME} wallet statement`, Author: APP_NAME },
    });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const naira = (k) => `NGN ${formatNaira(k, { symbol: false })}`; // Helvetica has no ₦ glyph
    const yellow = '#FBBC04';

    doc.rect(0, 0, doc.page.width, 90).fill('#050505');
    doc
      .fillColor('#FFFFFF')
      .font('Helvetica-Bold')
      .fontSize(18)
      .text('THE NINE ', 40, 32, { continued: true })
      .fillColor(yellow)
      .text('ENERGY');
    doc.fillColor('#A3A3A3').font('Helvetica').fontSize(10).text('Wallet statement', 40, 56);
    doc.fillColor('#111111').fontSize(10).moveDown(3);
    doc.text(`${user.first_name} ${user.last_name}`, 40, 110).text(user.email).text(user.phone);
    doc.text(
      `Period: ${lagos(from)} – ${lagos(new Date(to.getTime() - 1))} (Africa/Lagos)`,
      300,
      110,
      { width: 255, align: 'right' },
    );
    doc.text(`Generated: ${lagos(new Date())}`, 300, undefined, { width: 255, align: 'right' });

    const summaryY = 170;
    const box = (x, label, value) => {
      doc.roundedRect(x, summaryY, 120, 46, 6).fillAndStroke('#F7F7F7', '#E5E5E5');
      doc
        .fillColor('#666666')
        .fontSize(8)
        .text(label, x + 10, summaryY + 9);
      doc
        .fillColor('#111111')
        .font('Helvetica-Bold')
        .fontSize(10)
        .text(value, x + 10, summaryY + 24, { width: 104 });
      doc.font('Helvetica');
    };
    box(40, 'Opening balance', naira(data.openingBalance));
    box(170, 'Total credits', naira(data.credits));
    box(300, 'Total debits', naira(data.debits));
    box(430, 'Closing balance', naira(data.closingBalance));

    const cols = [40, 130, 255, 355, 430, 500];
    let y = 240;
    const header = () => {
      doc.rect(40, y - 4, 515, 18).fill('#111111');
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8);
      ['Date', 'Reference', 'Description', 'Credit', 'Debit', 'Balance'].forEach((h, i) =>
        doc.text(h, cols[i] + 3, y, {
          width: (cols[i + 1] || 555) - cols[i] - 6,
          align: i >= 3 ? 'right' : 'left',
        }),
      );
      doc.font('Helvetica').fillColor('#111111');
      y += 20;
    };
    header();
    if (!data.rows.length)
      doc
        .fontSize(9)
        .fillColor('#666666')
        .text('No transactions in this period.', 40, y + 6);
    data.rows.forEach((r, i) => {
      if (y > doc.page.height - 70) {
        doc.addPage();
        y = 50;
        header();
      }
      if (i % 2 === 0)
        doc
          .rect(40, y - 3, 515, 16)
          .fill('#FAFAFA')
          .fillColor('#111111');
      const amt = Number(r.amount);
      const vals = [
        lagos(r.created_at),
        r.reference,
        r.description,
        amt > 0 ? naira(amt) : '',
        amt < 0 ? naira(-amt) : '',
        naira(r.balance_after),
      ];
      doc.fontSize(7.5);
      vals.forEach((v, j) =>
        doc.text(v, cols[j] + 3, y, {
          width: (cols[j + 1] || 555) - cols[j] - 6,
          align: j >= 3 ? 'right' : 'left',
          lineBreak: false,
          ellipsis: true,
        }),
      );
      y += 16;
    });
    doc
      .fontSize(7)
      .fillColor('#999999')
      .text(
        `${APP_NAME} · Amounts in Nigerian Naira. This statement is generated from the wallet ledger.`,
        40,
        doc.page.height - 50,
        { width: 515, align: 'center' },
      );
    doc.end();
  });
}

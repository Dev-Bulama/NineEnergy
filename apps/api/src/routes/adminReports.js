import express from 'express';
import { z } from 'zod';
import { requireStaff, requirePermission } from '../middleware/auth.js';
import { audit } from '../auth/audit.js';
import { sendCsv } from '../lib/csv.js';
import { sendXlsx } from '../lib/xlsx.js';
import { sendPdf } from '../lib/pdf.js';
import { REPORTS, buildReport, flatten, pdfDoc } from '../admin/reports.js';

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const query = z.object({
  from: ymd.optional(),
  to: ymd.optional(),
  groupBy: z.enum(['day', 'week', 'month']).default('day'),
  format: z.enum(['json', 'csv', 'xlsx', 'pdf']).default('json'),
});

/** Admin › Reports, with CSV, Excel and PDF exports (exports are audit-logged). */
export function adminReportsRouter({ db }) {
  const r = express.Router();
  r.use('/admin', requireStaff({ db }));
  const can = requirePermission('reports.view');

  r.get('/admin/reports', can, (_req, res) => {
    res.json({ items: Object.entries(REPORTS).map(([key, title]) => ({ key, title })) });
  });

  r.get('/admin/reports/:kind', can, async (req, res) => {
    const q = query.parse(req.query);
    const report = await buildReport(db, req.params.kind, q);
    res.set('Cache-Control', 'no-store');
    if (q.format === 'json') return res.json(report);
    await audit(db, req, {
      action: 'reports.export',
      entityType: 'report',
      entityId: req.params.kind,
      after: { format: q.format, from: report.period.from, to: report.period.to },
    });
    const base = `nine-${req.params.kind}-${report.period.from}-to-${report.period.to}`;
    if (q.format === 'pdf') return sendPdf(res, `${base}.pdf`, pdfDoc(report, req.user.email));
    const [, header, ...rows] = flatten(report);
    // CSV/XLSX: first section's heading row is dropped; its column row is the header.
    if (q.format === 'csv') return sendCsv(res, `${base}.csv`, header, rows);
    return sendXlsx(res, `${base}.xlsx`, report.title.slice(0, 31), header, rows);
  });

  return r;
}

import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { FileDown, FileSpreadsheet, FileText } from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import {
  Card,
  Button,
  Select,
  Callout,
  Skeleton,
  StatCard,
  DataTable,
  useToast,
} from '../../../components/ui/index.js';
import { AdminPage, Tabs } from '../../../components/admin/kit.jsx';
import DateRange, { presetRange } from '../../../components/admin/DateRange.jsx';
import { StackedBars, compactNaira } from '../../../components/admin/charts.jsx';
import { useCan, NoPermission } from '../../../components/admin/AdminGate.jsx';
import { api, apiDownload } from '../../../lib/api.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { formatLagos } from '../../../lib/wallet.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';

const KINDS = [
  { value: 'sales', label: 'Sales' },
  { value: 'profit', label: 'Profit' },
  { value: 'top-users', label: 'Top customers' },
  { value: 'failures', label: 'Failures' },
  { value: 'funding', label: 'Wallet funding' },
  { value: 'referrals', label: 'Referrals' },
];
const GROUPS = [
  { value: 'day', label: 'By day' },
  { value: 'week', label: 'By week' },
  { value: 'month', label: 'By month' },
];
const FORMATS = [
  { ext: 'csv', label: 'CSV', icon: FileText },
  { ext: 'xlsx', label: 'Excel', icon: FileSpreadsheet },
  { ext: 'pdf', label: 'PDF', icon: FileDown },
];

function cell(type, v) {
  if (v == null || v === '') return '—';
  if (type === 'money') return formatNaira(Number(v));
  if (type === 'int') return Number(v).toLocaleString();
  if (type === 'pct') return `${Number(v).toFixed(1)}%`;
  if (type === 'datetime') return formatLagos(v);
  return String(v);
}
const summaryValue = (s) => cell(s.type, s.value);

function Section({ s }) {
  const numeric = (t) => t === 'money' || t === 'int' || t === 'pct';
  const columns = s.columns.map((c, i) => ({
    key: c.key,
    header: c.label,
    align: numeric(c.type) ? 'right' : undefined,
    primary: i === 0 || undefined,
    render: (row) =>
      c.link === 'user' && row.id ? (
        <Link to={`/admin/users/${row.id}`} className="hover:text-primary hover:underline">
          {cell(c.type, row[c.key])}
        </Link>
      ) : (
        <span
          className={[numeric(c.type) && 'tabular-nums', row._total && 'font-semibold']
            .filter(Boolean)
            .join(' ')}
        >
          {cell(c.type, row[c.key])}
        </span>
      ),
  }));
  const rows = s.rows.map((r, i) => ({ ...r, _k: i }));
  if (s.totals) rows.push({ ...s.totals, _k: 'totals', _total: true });
  return (
    <Card as="section" aria-labelledby={`sec-${s.key}`} className="space-y-3">
      <h2 id={`sec-${s.key}`} className="font-heading text-lg font-semibold sm:px-6 sm:pt-6">
        {s.heading}
      </h2>
      <DataTable
        wide={s.columns.length > 5}
        rowKey="_k"
        caption={s.heading}
        columns={columns}
        rows={rows}
        empty={{ title: 'No data', description: 'Nothing in this period.' }}
      />
    </Card>
  );
}

export default function Reports() {
  useDocumentMeta('Reports | Admin');
  const can = useCan();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const kind = KINDS.some((k) => k.value === params.get('kind')) ? params.get('kind') : 'sales';
  const preset = params.get('range') || 'month';
  const range =
    params.get('from') && params.get('to')
      ? { from: params.get('from'), to: params.get('to') }
      : presetRange(preset);
  const groupBy = params.get('groupBy') || 'day';
  const qs = `from=${range.from}&to=${range.to}&groupBy=${groupBy}`;
  const q = useQuery({
    queryKey: ['admin', 'report', kind, qs],
    queryFn: () => api(`/admin/reports/${kind}?${qs}`),
    enabled: can('reports.view'),
    placeholderData: (p) => p,
  });
  const [ext, setExt] = useState(null);
  const download = useSubmit(async (e) => {
    setExt(e);
    try {
      return await apiDownload(`/admin/reports/${kind}?${qs}&format=${e}`, `nine-${kind}.${e}`);
    } finally {
      setExt(null);
    }
  });
  const update = (patch) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  };

  if (!can('reports.view')) return <NoPermission />;
  const r = q.data;
  const chart =
    r?.chart &&
    (() => {
      const section = r.sections[0];
      return {
        series: r.chart.series,
        data: section.rows.map((row) => ({
          label: String(row[r.chart.x] ?? ''),
          values: Object.fromEntries(r.chart.series.map((s) => [s.key, Number(row[s.key]) || 0])),
        })),
      };
    })();

  return (
    <AdminPage
      title="Reports"
      description="Sales, profit and funding for any period, in Lagos time. Download as CSV, Excel or PDF."
      actions={FORMATS.map((f) => (
        <Button
          key={f.ext}
          size="sm"
          variant="secondary"
          leftIcon={f.icon}
          loading={ext === f.ext}
          disabled={download.pending || !r}
          onClick={async () => {
            if (!(await download.run(f.ext))) toast.error('Download failed. Try again.');
          }}
        >
          {f.label}
        </Button>
      ))}
    >
      <Tabs
        label="Report"
        value={kind}
        onChange={(v) => update({ kind: v === 'sales' ? '' : v })}
        tabs={KINDS}
      />
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative">
          <DateRange
            key={`${range.from}-${range.to}`}
            value={range}
            preset={params.get('from') ? 'custom' : preset}
            onChange={(rg, key) =>
              key === 'custom'
                ? update({ from: rg.from, to: rg.to, range: '' })
                : update({ range: key, from: '', to: '' })
            }
          />
        </div>
        {(kind === 'sales' || kind === 'funding') && (
          <div className="w-44">
            <Select
              aria-label="Group by"
              value={groupBy}
              onChange={(e) => update({ groupBy: e.target.value === 'day' ? '' : e.target.value })}
              options={GROUPS}
            />
          </div>
        )}
      </div>

      {q.isError ? (
        <Callout tone="danger">{q.error.message}</Callout>
      ) : !r ? (
        <Skeleton className="h-96" />
      ) : (
        <div className="space-y-6" aria-busy={q.isFetching || undefined}>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {r.summary.map((s) => (
              <StatCard key={s.label} label={s.label} value={summaryValue(s)} hint={s.hint} />
            ))}
          </div>
          {r.groupBy !== groupBy && (kind === 'sales' || kind === 'funding') && (
            <Callout tone="info">
              Long periods are grouped by {r.groupBy} to keep the chart readable.
            </Callout>
          )}
          {chart && chart.data.length > 0 && (
            <Card as="figure" className="space-y-3">
              <figcaption className="font-heading text-lg font-semibold">
                {r.sections[0].heading}
              </figcaption>
              <StackedBars
                data={chart.data}
                series={chart.series}
                format={(v, axis) => (axis ? compactNaira(v) : formatNaira(v))}
                ariaLabel={`${r.sections[0].heading}. The table below has the same figures.`}
              />
            </Card>
          )}
          {r.notes?.length > 0 && (
            <Callout tone="info">
              <ul className="list-disc space-y-1 pl-5">
                {r.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </Callout>
          )}
          {r.sections.map((s) => (
            <Section key={s.key} s={s} />
          ))}
          <p className="text-sm text-muted">
            {r.period.from} to {r.period.to} (Lagos time).
          </p>
        </div>
      )}
    </AdminPage>
  );
}

import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Upload, Landmark, Search, FileSpreadsheet } from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import {
  Card,
  Button,
  Select,
  Callout,
  Badge,
  StatusBadge,
  DataTable,
} from '../../../components/ui/index.js';
import { api } from '../../../lib/api.js';
import { formatLagos } from '../../../lib/wallet.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';
import { AdminError } from './VtpassLayout.jsx';

const FIELD_LABELS = {
  provider_transaction_id: 'Transaction ID',
  request_id: 'Request ID',
  product_name: 'Product',
  service_code: 'Service ID',
  beneficiary: 'Phone / meter / card',
  amount: 'Amount *',
  commission: 'Commission',
  total_charged: 'Total charged',
  status: 'Status *',
  vtpass_date: 'Date',
};
const KIND_LABEL = {
  catalogue: 'Catalogue',
  balance: 'Balance',
  transactions_file: 'File import',
  transactions_requery: 'Requery import',
  transactions_api: 'API import',
  sync: 'Auto-sync',
};
const MAX_BYTES = 10 * 1024 * 1024;

const toBase64 = (file) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(new Error('Couldn’t read the file.'));
    r.readAsDataURL(file);
  });

export default function Imports() {
  useDocumentMeta('VTpass imports | Admin');
  const qc = useQueryClient();
  const runs = useQuery({
    queryKey: ['admin', 'vtpass', 'imports'],
    queryFn: () => api('/admin/vtpass/imports'),
    retry: false,
  });
  const refreshRuns = () => qc.invalidateQueries({ queryKey: ['admin', 'vtpass', 'imports'] });

  const balance = useSubmit(async () => {
    const r = await api('/admin/vtpass/balance/snapshot', { method: 'POST' });
    qc.invalidateQueries({ queryKey: ['admin', 'vtpass', 'overview'] });
    return r;
  });
  const [balanceResult, setBalanceResult] = useState(null);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        <Card className="space-y-3">
          <h2 className="flex items-center gap-2 font-heading text-xl font-semibold">
            <Landmark className="h-5 w-5 text-primary" aria-hidden /> Balance
          </h2>
          <p className="text-[15px] text-muted">Fetch the current VTpass wallet balance.</p>
          {balance.error && <AdminError error={balance.error} />}
          {balanceResult && (
            <Callout tone="success">VTpass balance: {formatNaira(balanceResult.balance)}</Callout>
          )}
          <Button
            variant="secondary"
            loading={balance.pending}
            onClick={async () => setBalanceResult(await balance.run())}
          >
            Import balance
          </Button>
        </Card>
        <RequeryImport onDone={refreshRuns} />
      </div>

      <FileImport onDone={refreshRuns} />

      <section aria-labelledby="runs-h" className="space-y-3">
        <h2 id="runs-h" className="font-heading text-xl font-semibold">
          Import history
        </h2>
        {runs.isError && <AdminError error={runs.error} />}
        <Card padded={false} className="p-4">
          <DataTable
            caption="Import history"
            loading={runs.isPending}
            rows={runs.data?.items || []}
            columns={[
              {
                key: 'kind',
                header: 'Import',
                primary: true,
                render: (r) => (
                  <span>
                    <span className="block font-medium">{KIND_LABEL[r.kind] || r.kind}</span>
                    {r.file_name && (
                      <span className="block truncate text-sm text-muted">{r.file_name}</span>
                    )}
                  </span>
                ),
              },
              {
                key: 'status',
                header: 'Status',
                render: (r) => (
                  <Badge
                    tone={
                      r.status === 'completed'
                        ? 'success'
                        : r.status === 'failed'
                          ? 'danger'
                          : 'neutral'
                    }
                  >
                    {r.status}
                  </Badge>
                ),
              },
              {
                key: 'counts',
                header: 'Result',
                render: (r) => (
                  <span className="text-sm text-muted">
                    {Object.entries(r.counts || {})
                      .filter(([, v]) => typeof v === 'number' && v)
                      .slice(0, 4)
                      .map(([k, v]) => `${k} ${v}`)
                      .join(' · ') || '—'}
                  </span>
                ),
              },
              {
                key: 'started_at',
                header: 'When',
                hideOnMobile: true,
                render: (r) => (
                  <span className="text-sm">
                    {formatLagos(r.started_at)}
                    {r.by ? ` · ${r.by}` : ''}
                  </span>
                ),
              },
            ]}
            empty={{ title: 'No imports yet', description: 'Imports you run appear here.' }}
          />
        </Card>
      </section>
    </div>
  );
}

function RequeryImport({ onDone }) {
  const [ids, setIds] = useState('');
  const [ours, setOurs] = useState(true);
  const [out, setOut] = useState(null);
  const run = useSubmit(async () => {
    const r = await api('/admin/vtpass/imports/requery', {
      method: 'POST',
      body: {
        requestIds: ids
          .split(/[\s,]+/)
          .map((s) => s.trim())
          .filter(Boolean),
        ours,
      },
    });
    setOut(r);
    onDone();
  });
  return (
    <Card className="space-y-3">
      <h2 className="flex items-center gap-2 font-heading text-xl font-semibold">
        <Search className="h-5 w-5 text-primary" aria-hidden /> Requery
      </h2>
      <p className="text-[15px] text-muted">
        Ask VTpass for the latest status of request IDs. Our pending orders settle (or refund)
        automatically; nothing else moves money.
      </p>
      <label className="block text-[15px] font-medium" htmlFor="rq-ids">
        Request IDs (optional, one per line)
      </label>
      <textarea
        id="rq-ids"
        rows={3}
        value={ids}
        onChange={(e) => setIds(e.target.value)}
        className="w-full rounded-input border border-line bg-surface-2 p-3 font-mono text-base md:text-sm"
      />
      <label className="flex items-center gap-3 text-[15px]">
        <input
          type="checkbox"
          checked={ours}
          onChange={(e) => setOurs(e.target.checked)}
          className="h-5 w-5"
        />
        Include our latest 500 orders
      </label>
      {run.error && <AdminError error={run.error} />}
      {out && (
        <Callout tone="success">
          Requested {out.counts.requested} · found {out.counts.found} · not on VTpass{' '}
          {out.counts.notFound} · settled {out.counts.settled} · matched {out.counts.matched}
          {out.counts.errors ? ` · ${out.counts.errors} errors` : ''}
        </Callout>
      )}
      <Button
        variant="secondary"
        loading={run.pending}
        disabled={!ours && !ids.trim()}
        onClick={() => run.run()}
      >
        Run requery import
      </Button>
    </Card>
  );
}

function FileImport({ onDone }) {
  const input = useRef(null);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [mapping, setMapping] = useState({});
  const [result, setResult] = useState(null);

  const upload = useSubmit(async (f, map) => {
    if (f.size > MAX_BYTES) throw new Error('That file is over 10 MB. Split the export by date.');
    const p = await api('/admin/vtpass/imports/file', {
      method: 'POST',
      body: {
        fileName: f.name,
        contentBase64: await toBase64(f),
        ...(map ? { mapping: map } : {}),
      },
    });
    setPreview(p);
    setMapping(p.mapping);
    setResult(null);
  });
  const confirm = useSubmit(async () => {
    const clean = Object.fromEntries(
      Object.entries(mapping).filter(([, v]) => v !== '' && v != null),
    );
    const r = await api(`/admin/vtpass/imports/${preview.runId}/confirm`, {
      method: 'POST',
      body: { mapping: clean },
    });
    setResult(r.counts);
    setPreview(null);
    setFile(null);
    onDone();
  });

  const headerOptions = [
    { value: '', label: '— not in file —' },
    ...(preview?.headers || []).map((h, i) => ({
      value: String(i),
      label: h || `Column ${i + 1}`,
    })),
  ];
  const mappingChanged = preview && JSON.stringify(mapping) !== JSON.stringify(preview.mapping);

  return (
    <Card className="space-y-4">
      <h2 className="flex items-center gap-2 font-heading text-xl font-semibold">
        <FileSpreadsheet className="h-5 w-5 text-primary" aria-hidden /> Transactions file
      </h2>
      <p className="text-[15px] text-muted">
        Upload the CSV or Excel export from VTpass → Transactions. Re-uploading the same file is
        safe: rows already imported are skipped. Imported history never changes wallets.
      </p>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <input
          ref={input}
          type="file"
          accept=".csv,.xlsx,text/csv"
          className="sr-only"
          id="vt-file"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) {
              setFile(f);
              upload.run(f);
            }
          }}
        />
        <Button
          as="label"
          htmlFor="vt-file"
          variant="secondary"
          leftIcon={Upload}
          loading={upload.pending}
          className="cursor-pointer"
        >
          Choose file
        </Button>
        {file && <span className="truncate text-sm text-muted">{file.name}</span>}
      </div>
      {upload.error && <AdminError error={upload.error} />}
      {result && (
        <Callout tone="success" title="Import complete">
          {result.rows} rows · {result.inserted} new · {result.updated} updated · {result.skipped}{' '}
          already imported · {result.invalid} invalid · {result.matched ?? 0} matched.{' '}
          <Link to="/admin/vtpass/reconciliation" className="underline">
            Review reconciliation
          </Link>
        </Callout>
      )}

      {preview && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {Object.keys(FIELD_LABELS).map((k) => (
              <Select
                key={k}
                label={FIELD_LABELS[k]}
                value={mapping[k] == null ? '' : String(mapping[k])}
                onChange={(e) =>
                  setMapping((m) => ({
                    ...m,
                    [k]: e.target.value === '' ? undefined : Number(e.target.value),
                  }))
                }
                options={headerOptions}
              />
            ))}
          </div>
          {preview.missingRequired.length > 0 && (
            <Callout tone="warning">
              Choose the column for: {preview.missingRequired.join(', ')}.
            </Callout>
          )}
          <p className="text-[15px]">
            {preview.totalRows} rows · <strong>{preview.invalidRows} invalid</strong>
            {preview.invalidRows > 0 && ' (skipped)'}
          </p>
          {preview.preview.length > 0 && (
            <div className="relative max-h-80 overflow-auto rounded-input border border-line">
              <table className="w-full min-w-[40rem] text-sm">
                <caption className="sr-only">First rows of the file</caption>
                <thead className="sticky top-0 bg-surface-2 text-left text-muted">
                  <tr>
                    <th className="p-2 font-medium">Line</th>
                    <th className="p-2 font-medium">Request ID</th>
                    <th className="p-2 font-medium">Product</th>
                    <th className="p-2 font-medium">Beneficiary</th>
                    <th className="p-2 text-right font-medium">Amount</th>
                    <th className="p-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {preview.preview.slice(0, 20).map((r) => (
                    <tr key={r.line} className={r.errors?.length ? 'text-danger' : undefined}>
                      <td className="p-2">{r.line}</td>
                      <td className="p-2 font-mono">{r.request_id || '—'}</td>
                      <td className="p-2">{r.product_name || '—'}</td>
                      <td className="p-2">{r.beneficiary || '—'}</td>
                      <td className="p-2 text-right tabular-nums">
                        {r.amount == null ? '—' : formatNaira(r.amount)}
                      </td>
                      <td className="p-2">
                        {r.errors?.length ? r.errors.join(', ') : <StatusBadge status={r.status} />}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {confirm.error && <AdminError error={confirm.error} />}
          <div className="flex flex-col gap-3 sm:flex-row">
            {mappingChanged && (
              <Button
                variant="secondary"
                loading={upload.pending}
                onClick={() => upload.run(file, mapping)}
              >
                Re-check with these columns
              </Button>
            )}
            <Button
              loading={confirm.pending}
              disabled={mapping.amount == null || mapping.status == null || mappingChanged}
              onClick={() => confirm.run()}
            >
              Import {preview.totalRows - preview.invalidRows} rows
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}

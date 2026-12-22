import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { formatNaira } from '@nine/shared/money';
import { Download, FileUp, Layers } from 'lucide-react';
import { Button, Callout, Card, EmptyState, Select, Skeleton } from '../../components/ui/index.js';
import { BatchBadge } from './BulkBatch.jsx';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useSubmit } from '../../lib/useSubmit.js';
import { formatLagos } from '../../lib/wallet.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';

const TEMPLATES = {
  airtime: 'phone,network,amount\n08031234567,MTN,500\n08021234567,Airtel,1000\n',
  data: 'phone,network,plan\n08031234567,MTN,mtn-1gb-1000\n08021234567,Airtel,airt-1000\n',
};

function downloadTemplate(category) {
  const url = URL.createObjectURL(new Blob([TEMPLATES[category]], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `bulk-${category}-template.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Bulk purchase: upload a CSV of airtime or data top-ups (agents and resellers). */
export default function Bulk() {
  useDocumentMeta('Bulk purchase | The Nine Energy');
  const { user } = useAuth();
  const navigate = useNavigate();
  const fileRef = useRef(null);
  const [category, setCategory] = useState('airtime');
  const [file, setFile] = useState(null);
  const [csv, setCsv] = useState('');
  const allowed = ['agent', 'reseller'].includes(user?.pricingTier);
  const list = useQuery({
    queryKey: ['bulk'],
    queryFn: ({ signal }) => api('/bulk', { signal }),
    enabled: allowed,
  });
  const preview = useSubmit(async () => {
    const { batch } = await api('/bulk/preview', {
      method: 'POST',
      body: { category, csv, fileName: file?.name || null },
    });
    navigate(`/app/bulk/${batch.id}`);
  });
  const pick = (f) => {
    setFile(f || null);
    if (!f) return setCsv('');
    const reader = new FileReader();
    reader.onload = () => setCsv(String(reader.result || ''));
    reader.readAsText(f);
  };

  if (!allowed)
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <h1 className="font-heading text-3xl font-bold">Bulk purchase</h1>
        <EmptyState
          icon={Layers}
          title="For agents and resellers"
          description="Top up many numbers from one spreadsheet. Ask to upgrade your account first."
          action={
            <Button as={Link} to="/app/settings/developers">
              Ask to upgrade
            </Button>
          }
        />
      </div>
    );

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="font-heading text-3xl font-bold">Bulk purchase</h1>
        <p className="mt-2 text-muted">
          Airtime or data for up to 500 numbers at once, paid from your wallet. You’ll see every row
          and the total before anything is bought.
        </p>
      </div>
      <Card className="space-y-5">
        <form
          className="space-y-5"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            preview.run();
          }}
        >
          {preview.error && (
            <Callout tone="danger">{preview.fields.csv || preview.error.message}</Callout>
          )}
          <Select
            label="What are you buying?"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            options={[
              { value: 'airtime', label: 'Airtime' },
              { value: 'data', label: 'Data bundles' },
            ]}
          />
          <div className="space-y-2">
            <p className="text-sm font-medium">CSV file</p>
            <p className="text-sm text-muted">
              Columns: <code className="font-mono">phone</code>,{' '}
              <code className="font-mono">network</code> (MTN, Airtel, Glo or 9mobile) and{' '}
              {category === 'airtime' ? (
                <>
                  <code className="font-mono">amount</code> in naira.
                </>
              ) : (
                <>
                  <code className="font-mono">plan</code> (the plan code or its exact name from Buy
                  › Data).
                </>
              )}
            </p>
            <input
              ref={fileRef}
              id="bulk-file"
              type="file"
              accept=".csv,text/csv"
              aria-label="CSV file"
              tabIndex={-1}
              className="sr-only"
              onChange={(e) => pick(e.target.files?.[0])}
            />
            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant="secondary"
                leftIcon={FileUp}
                onClick={() => fileRef.current?.click()}
                aria-describedby="bulk-file-name"
              >
                {file ? 'Choose another file' : 'Choose CSV file'}
              </Button>
              <span id="bulk-file-name" className="text-sm text-muted">
                {file ? file.name : 'No file chosen'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => downloadTemplate(category)}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-primary underline"
            >
              <Download className="h-4 w-4" aria-hidden /> Download a template
            </button>
          </div>
          <Button type="submit" loading={preview.pending} disabled={!csv}>
            Check rows
          </Button>
        </form>
      </Card>

      <section aria-labelledby="past-heading" className="space-y-3">
        <h2 id="past-heading" className="font-heading text-xl font-semibold">
          Recent batches
        </h2>
        {list.isPending && <Skeleton className="h-24" />}
        {list.data?.items.length === 0 && <p className="text-muted">No batches yet.</p>}
        {list.data?.items.length > 0 && (
          <Card padded={false}>
            <ul className="divide-y divide-line">
              {list.data.items.map((b) => (
                <li key={b.id}>
                  <Link
                    to={`/app/bulk/${b.id}`}
                    className="flex flex-wrap items-center gap-3 p-4 hover:bg-white/5 sm:px-5"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">
                        {b.category === 'airtime' ? 'Airtime' : 'Data'} · {b.rowsValid} numbers
                      </span>
                      <span className="block truncate text-sm text-muted">
                        {b.fileName ? `${b.fileName} · ` : ''}
                        {formatLagos(b.confirmedAt || b.createdAt)}
                      </span>
                    </span>
                    <span className="tabular-nums">{formatNaira(b.total)}</span>
                    <BatchBadge status={b.status} />
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>
    </div>
  );
}

import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileUp, Users } from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import {
  Card,
  Badge,
  Button,
  Callout,
  DataTable,
  EmptyState,
  useToast,
} from '../../../components/ui/index.js';
import { AdminPage } from '../../../components/admin/kit.jsx';
import { useCan, NoPermission } from '../../../components/admin/AdminGate.jsx';
import { api } from '../../../lib/api.js';
import { formatLagos } from '../../../lib/wallet.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';
import { UsersTabs } from './UsersTabs.jsx';

export const importsKey = ['admin', 'user-imports'];

const OUTCOME = {
  new: ['success', 'Will be added'],
  exists: ['neutral', 'Already registered'],
  duplicate: ['neutral', 'Repeated in the file'],
  invalid_email: ['danger', 'No valid email'],
};
const WARNING = {
  phone_invalid: 'Phone isn’t a Nigerian mobile: they’ll add one',
  phone_missing: 'No phone: they’ll add one',
  phone_taken: 'Phone belongs to another account: they’ll add one',
  inactive: 'Inactive on the old app',
  balance: 'Had a wallet balance (not credited)',
  no_name: 'No name in the file: shown as “Customer” until they update it',
};

/** Admin › Users › Import: bring customers over from the old app's export. */
export default function UserImport() {
  useDocumentMeta('Import customers | Admin');
  const can = useCan();
  const qc = useQueryClient();
  const toast = useToast();
  const fileRef = useRef(null);
  const [runId, setRunId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const allowed = can('users.write');

  const list = useQuery({
    queryKey: importsKey,
    queryFn: () => api('/admin/users/imports'),
    enabled: allowed,
  });
  const run = useQuery({
    queryKey: [...importsKey, runId],
    queryFn: () => api(`/admin/users/imports/${runId}`),
    enabled: allowed && Boolean(runId),
    refetchInterval: (q) => (q.state.data?.status === 'importing' ? 2000 : false),
  });
  if (!allowed) return <NoPermission />;

  const pick = (f) => {
    if (!f) return;
    setError(null);
    if (f.size > 14_000_000) return setError('That file is too big. Split it into smaller files.');
    const reader = new FileReader();
    reader.onload = async () => {
      setBusy(true);
      try {
        const out = await api('/admin/users/imports', {
          method: 'POST',
          body: { filename: f.name, csv: String(reader.result || '') },
        });
        qc.setQueryData([...importsKey, out.id], out);
        setRunId(out.id);
        qc.invalidateQueries({ queryKey: importsKey, exact: true });
      } catch (e) {
        setError(e.message);
      } finally {
        setBusy(false);
        if (fileRef.current) fileRef.current.value = '';
      }
    };
    reader.readAsText(f);
  };

  const confirm = async () => {
    setBusy(true);
    try {
      await api(`/admin/users/imports/${runId}/confirm`, {
        method: 'POST',
        body: {},
      });
      toast.success('Import started. Accounts are being created.');
      qc.invalidateQueries({ queryKey: importsKey });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const discard = async () => {
    await api(`/admin/users/imports/${runId}`, { method: 'DELETE' }).catch(() => {});
    setRunId(null);
    qc.invalidateQueries({ queryKey: importsKey });
  };

  const r = run.data;
  const s = r?.summary;
  const toCreate = s ? s.new : 0;

  return (
    <AdminPage
      title="Users"
      description="Bring customers over from the old app. They confirm their account by a code sent to their email, then choose a new password."
    >
      <UsersTabs />
      <Card className="space-y-4">
        <div>
          <h2 className="font-heading text-xl font-bold">Import customers</h2>
          <p className="mt-1 text-muted">
            Upload the CSV exported from the old app. Columns we read: Full Name (or First Name and
            Last Name), Email, Phone, Orders, Wallet Balance and Status. From Excel, use File › Save
            as › CSV.
          </p>
        </div>
        <input
          ref={fileRef}
          id="import-file"
          type="file"
          accept=".csv,text/csv"
          aria-label="Customer list (CSV)"
          tabIndex={-1}
          className="sr-only"
          onChange={(e) => pick(e.target.files?.[0])}
        />
        <Button leftIcon={FileUp} loading={busy && !r} onClick={() => fileRef.current?.click()}>
          Choose CSV file
        </Button>
        {error && <Callout tone="danger">{error}</Callout>}
      </Card>

      {r && s && (
        <Card className="space-y-5" aria-live="polite">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-heading text-xl font-bold">{r.filename}</h2>
              <p className="text-muted">
                {s.total.toLocaleString()} rows ·{' '}
                {r.status === 'preview'
                  ? 'checked, nothing added yet'
                  : r.status === 'importing'
                    ? `adding… ${r.created.toLocaleString()} so far`
                    : `${r.created.toLocaleString()} added ${formatLagos(r.importedAt)}`}
              </p>
            </div>
            <Badge
              tone={
                r.status === 'imported' ? 'success' : r.status === 'importing' ? 'info' : 'warning'
              }
            >
              {r.status === 'preview'
                ? 'Preview'
                : r.status === 'importing'
                  ? 'Importing'
                  : 'Imported'}
            </Badge>
          </div>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="New customers" value={s.new} strong />
            <Stat label="Already registered" value={s.exists} />
            <Stat label="Repeated in the file" value={s.duplicate} />
            <Stat label="Can’t be added" value={s.invalid} />
            <Stat label="Will add a phone number" value={s.noPhone} />
            <Stat label="Inactive on the old app" value={s.inactive} />
            <Stat label="Had orders" value={s.withOrders} />
            <Stat
              label="Wallet balances in the file"
              value={s.withBalance ? formatNaira(s.balanceTotal) : '₦0'}
            />
          </dl>
          {s.withBalance > 0 && (
            <Callout tone="warning" title="Wallet balances are not credited">
              {s.withBalance.toLocaleString()} customers had a balance on the old app (
              {formatNaira(s.balanceTotal)} in all). The import only creates accounts. Each
              customer’s old balance is shown on their profile, so you can credit it with a wallet
              adjustment, which a second admin approves.
            </Callout>
          )}
          {r.status === 'preview' && (
            <>
              {s.invalid > 0 && (
                <Callout
                  tone="warning"
                  title={`${s.invalid.toLocaleString()} rows have no valid email`}
                >
                  Customers sign back in with their email, so these rows can’t be added yet.{' '}
                  <a
                    className="font-semibold text-primary underline"
                    href={`/api/v1/admin/users/imports/${r.id}/skipped.csv`}
                  >
                    Download them
                  </a>
                  , add the emails, and upload that file. Everyone else is added now.
                </Callout>
              )}
              <div className="flex flex-wrap gap-3">
                <Button onClick={confirm} loading={busy} disabled={toCreate < 1}>
                  {`Add ${toCreate.toLocaleString()} customers`}
                </Button>
                <Button variant="secondary" onClick={discard} disabled={busy}>
                  Discard
                </Button>
              </div>
              <p className="text-sm text-muted">
                Everyone new in the file is added, active or inactive. Nobody is emailed by the
                import. When a customer signs in or signs up with their email or phone, they see
                “Welcome back”, get a code by email and choose a new password.
              </p>
            </>
          )}
          {r.stalled && (
            <Callout tone="warning" title="The import stopped part-way">
              The server restarted while customers were being added. Carry on to add the rest;
              nobody is added twice.{' '}
              <Button size="sm" className="mt-2" onClick={confirm} loading={busy}>
                Carry on
              </Button>
            </Callout>
          )}
          {r.status === 'imported' && (
            <Callout tone="success">
              {r.created.toLocaleString()} customers added, active and inactive.{' '}
              {r.claimed.toLocaleString()} have confirmed their account so far.
              <Link to="/admin/users?source=imported" className="font-semibold underline">
                See them in the user list
              </Link>
              . Tip: send them a message from Notifications › Broadcasts telling them to sign in.
            </Callout>
          )}
          {r.sample?.length > 0 && (
            <DataTable
              caption="Rows to look at first (problems, then the rest)"
              wide
              rows={r.sample.map((x) => ({ ...x, id: x.line }))}
              columns={[
                { key: 'line', header: 'Row', render: (x) => x.line },
                {
                  key: 'name',
                  header: 'Customer',
                  primary: true,
                  render: (x) => (
                    <span className="block min-w-0">
                      <span className="block truncate font-medium">
                        {`${x.firstName} ${x.lastName}`.trim() || '—'}
                      </span>
                      <span className="block truncate text-sm text-muted">{x.email || '—'}</span>
                    </span>
                  ),
                },
                {
                  key: 'phone',
                  header: 'Phone',
                  hideOnMobile: true,
                  render: (x) => x.phone || x.phoneRaw || '—',
                },
                {
                  key: 'outcome',
                  header: 'Result',
                  render: (x) => (
                    <span className="block text-sm">
                      <Badge tone={OUTCOME[x.outcome][0]}>{OUTCOME[x.outcome][1]}</Badge>
                      {x.warnings.map((w) => (
                        <span key={w} className="mt-1 block text-muted">
                          {WARNING[w]}
                        </span>
                      ))}
                    </span>
                  ),
                },
              ]}
            />
          )}
        </Card>
      )}

      <Card padded={false} className="p-4">
        <h2 className="mb-3 px-1 font-heading text-lg font-bold">Earlier imports</h2>
        {list.data?.items.length ? (
          <ul className="divide-y divide-border">
            {list.data.items.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{x.filename}</span>
                  <span className="block text-sm text-muted">
                    {x.status === 'preview'
                      ? `Not imported · ${x.summary.new.toLocaleString()} new`
                      : `${x.created.toLocaleString()} added · ${x.claimed.toLocaleString()} confirmed`}{' '}
                    · {formatLagos(x.createdAt)}
                  </span>
                </span>
                <Button size="sm" variant="secondary" onClick={() => setRunId(x.id)}>
                  Open
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={Users}
            title="No imports yet"
            description="Files you upload are listed here with how many customers have confirmed."
          />
        )}
      </Card>
    </AdminPage>
  );
}

function Stat({ label, value, strong }) {
  return (
    <div className="rounded-xl border border-border p-3">
      <dt className="text-sm text-muted">{label}</dt>
      <dd
        className={strong ? 'mt-1 text-2xl font-bold text-primary' : 'mt-1 text-xl font-semibold'}
      >
        {typeof value === 'number' ? value.toLocaleString() : value}
      </dd>
    </div>
  );
}

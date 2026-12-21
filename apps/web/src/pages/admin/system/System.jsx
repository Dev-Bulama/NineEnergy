import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Play, RefreshCw, Search } from 'lucide-react';
import {
  Card,
  Button,
  Input,
  Select,
  Callout,
  Skeleton,
  Badge,
  Modal,
  DataTable,
  StatCard,
} from '../../../components/ui/index.js';
import {
  AdminPage,
  Tabs,
  Pagination,
  Facts,
  useDebounced,
} from '../../../components/admin/kit.jsx';
import { useCan, NoPermission } from '../../../components/admin/AdminGate.jsx';
import { api, apiDownload } from '../../../lib/api.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { formatLagos } from '../../../lib/wallet.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';
import { useToast } from '../../../components/ui/index.js';

const TABS = [
  { value: 'audit', label: 'Audit log' },
  { value: 'health', label: 'System health' },
];

const ENTITY_LINK = {
  user: (id) => `/admin/users/${id}`,
  transaction: (id) => `/admin/transactions/${id}`,
  ticket: (id) => `/admin/support/${id}`,
};

/** Flatten nested objects to dotted keys so before/after can be compared row by row. */
function flat(v, prefix = '', out = {}) {
  if (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length) {
    for (const [k, x] of Object.entries(v)) flat(x, prefix ? `${prefix}.${k}` : k, out);
  } else if (prefix) out[prefix] = v;
  return out;
}
const show = (v) =>
  v === undefined
    ? '—'
    : v === null
      ? 'null'
      : typeof v === 'object'
        ? JSON.stringify(v)
        : String(v);

function AuditDetail({ id, onClose }) {
  const q = useQuery({
    queryKey: ['admin', 'audit', id],
    queryFn: () => api(`/admin/audit-logs/${id}`),
  });
  const e = q.data;
  const before = flat(e?.before || {});
  const after = flat(e?.after || {});
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
  return (
    <Modal open size="lg" onClose={onClose} title={e ? e.action : 'Audit entry'}>
      {q.isPending ? (
        <Skeleton className="h-48" />
      ) : q.isError ? (
        <Callout tone="danger">{q.error.message}</Callout>
      ) : (
        <div className="space-y-5">
          <Facts
            items={[
              ['When', formatLagos(e.createdAt)],
              ['By', e.actor ? `${e.actor.name} (${e.actor.email})` : 'System'],
              ['Entity', e.entityType ? `${e.entityType} ${e.entityId || ''}` : '—'],
              ['IP address', e.ip || '—'],
              ['Request ID', e.requestId || '—'],
              ['Device', e.userAgent || '—'],
            ]}
          />
          {keys.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">Changes</caption>
                <thead>
                  <tr className="border-b border-line text-left">
                    <th scope="col" className="py-2 pr-4 font-medium">
                      Field
                    </th>
                    <th scope="col" className="py-2 pr-4 font-medium">
                      Before
                    </th>
                    <th scope="col" className="py-2 font-medium">
                      After
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {keys.map((k) => {
                    const changed = show(before[k]) !== show(after[k]);
                    return (
                      <tr key={k} className="border-b border-line/60 align-top last:border-0">
                        <th scope="row" className="py-2 pr-4 font-mono text-xs font-normal">
                          {k}
                        </th>
                        <td className="break-all py-2 pr-4 font-mono text-xs text-muted">
                          {show(before[k])}
                        </td>
                        <td
                          className={`break-all py-2 font-mono text-xs ${changed ? 'text-primary' : 'text-muted'}`}
                        >
                          {show(after[k])}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-muted">No details were recorded for this action.</p>
          )}
        </div>
      )}
    </Modal>
  );
}

function AuditLog() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') || '');
  const debounced = useDebounced(q.trim());
  const [open, setOpen] = useState(null);
  const filters = {
    q: debounced,
    action: params.get('action') || '',
    entityType: params.get('entityType') || '',
    entityId: params.get('entityId') || '',
    actor: params.get('actor') || '',
    from: params.get('from') || '',
    to: params.get('to') || '',
  };
  const page = Number(params.get('page')) || 1;
  const qs = new URLSearchParams(
    Object.entries({ ...filters, page: String(page) }).filter(([, v]) => v),
  ).toString();
  const list = useQuery({
    queryKey: ['admin', 'audit', qs],
    queryFn: () => api(`/admin/audit-logs?${qs}`),
    placeholderData: (p) => p,
  });
  const setFilter = (k, v) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    next.delete('page');
    setParams(next, { replace: true });
  };
  const exporting = useSubmit(() =>
    apiDownload(
      `/admin/audit-logs/export.csv?${qs.replace(/(^|&)page=\d+/, '')}`,
      'nine-audit-log.csv',
    ),
  );
  const d = list.data;
  return (
    <div className="space-y-4">
      <Card className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-[2fr_1fr_1fr_1fr_1fr]">
          <Input
            label="Search"
            leftIcon={Search}
            placeholder="Action, email, entity or request ID"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setFilter('page', '');
            }}
            onClear={q ? () => setQ('') : undefined}
          />
          <Select
            label="Entity"
            value={filters.entityType}
            onChange={(e) => setFilter('entityType', e.target.value)}
            options={[
              { value: '', label: 'All' },
              ...(d?.entityTypes || []).map((t) => ({ value: t, label: t })),
            ]}
          />
          <Select
            label="By"
            value={filters.actor === 'system' ? 'system' : ''}
            onChange={(e) => setFilter('actor', e.target.value)}
            options={[
              { value: '', label: 'Anyone' },
              { value: 'system', label: 'System only' },
            ]}
          />
          <Input
            label="From"
            type="date"
            value={filters.from}
            onChange={(e) => setFilter('from', e.target.value)}
          />
          <Input
            label="To"
            type="date"
            value={filters.to}
            onChange={(e) => setFilter('to', e.target.value)}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted" aria-live="polite">
            {d ? `${d.total.toLocaleString()} entries` : 'Loading…'}
            {filters.entityId ? ` for ${filters.entityType} ${filters.entityId}` : ''}
            {filters.action ? ` · action starts with “${filters.action}”` : ''}
          </p>
          <div className="flex gap-2">
            {(filters.entityId || filters.action || filters.actor) && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setParams(params.get('tab') ? { tab: params.get('tab') } : {})}
              >
                Clear filters
              </Button>
            )}
            <Button
              size="sm"
              variant="secondary"
              leftIcon={Download}
              loading={exporting.pending}
              onClick={async () => {
                if (!(await exporting.run())) toast.error('Export failed. Try again.');
              }}
            >
              Export CSV
            </Button>
          </div>
        </div>
      </Card>
      {list.isError ? (
        <Callout tone="danger">{list.error.message}</Callout>
      ) : (
        <Card>
          <DataTable
            wide
            loading={list.isPending}
            rowKey="id"
            caption="Audit log"
            onRowClick={(r) => setOpen(r.id)}
            empty={{ title: 'No entries', description: 'Nothing matches these filters.' }}
            columns={[
              {
                key: 'createdAt',
                header: 'When',
                render: (r) => (
                  <span className="whitespace-nowrap">{formatLagos(r.createdAt)}</span>
                ),
              },
              {
                key: 'action',
                header: 'Action',
                primary: true,
                render: (r) => (
                  <button
                    type="button"
                    className="text-left font-mono text-sm hover:text-primary"
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpen(r.id);
                    }}
                  >
                    {r.action}
                  </button>
                ),
              },
              {
                key: 'entity',
                header: 'Entity',
                render: (r) =>
                  r.entityType ? (
                    <span className="text-sm">
                      {r.entityType}{' '}
                      {r.entityId &&
                        (ENTITY_LINK[r.entityType] ? (
                          <Link
                            to={ENTITY_LINK[r.entityType](r.entityId)}
                            onClick={(e) => e.stopPropagation()}
                            className="font-mono text-xs text-primary hover:underline"
                          >
                            {r.entityId.slice(0, 18)}
                          </Link>
                        ) : (
                          <span className="font-mono text-xs text-muted">
                            {r.entityId.slice(0, 18)}
                          </span>
                        ))}
                    </span>
                  ) : (
                    '—'
                  ),
              },
              {
                key: 'actor',
                header: 'By',
                render: (r) =>
                  r.actor ? (
                    <button
                      type="button"
                      className="text-left hover:text-primary"
                      title="Show only this person’s actions"
                      onClick={(e) => {
                        e.stopPropagation();
                        setFilter('actor', r.actor.id);
                      }}
                    >
                      {r.actor.name}
                    </button>
                  ) : (
                    <Badge tone="neutral">System</Badge>
                  ),
              },
              { key: 'ip', header: 'IP', hideOnMobile: true, render: (r) => r.ip || '—' },
            ]}
            rows={d?.items || []}
          />
          <div>
            <Pagination
              page={page}
              pageSize={d?.pageSize || 50}
              total={d?.total || 0}
              onPage={(p) => {
                const next = new URLSearchParams(params);
                next.set('page', String(p));
                setParams(next);
              }}
            />
          </div>
        </Card>
      )}
      {open && <AuditDetail id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

const fmtBytes = (b) => (b == null ? '—' : `${(b / 1024 ** 3).toFixed(1)} GB`);
const fmtUptime = (s) => {
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
};
const PROVIDER_LABEL = {
  paystack: 'Paystack',
  vtpass: 'VTpass',
  termii: 'Termii (SMS)',
  smtp: 'Email (SMTP)',
  captcha: 'Captcha',
  kyc: 'Identity checks',
  apns: 'Apple push',
};
const JOB_TONE = { completed: 'success', failed: 'danger', running: 'info', skipped: 'neutral' };

function Health() {
  const can = useCan();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({
    queryKey: ['admin', 'system'],
    queryFn: () => api('/admin/system'),
    refetchInterval: 60_000,
  });
  const [running, setRunning] = useState(null);
  const run = useSubmit(async (name) => {
    setRunning(name);
    try {
      const out = await api(`/admin/system/jobs/${name}/run`, { method: 'POST' });
      toast.success(`${name} ran in ${out.ms} ms`);
      await qc.invalidateQueries({ queryKey: ['admin', 'system'] });
      return out;
    } finally {
      setRunning(null);
    }
  });
  if (q.isPending) return <Skeleton className="h-96" />;
  if (q.isError) return <Callout tone="danger">{q.error.message}</Callout>;
  const h = q.data;
  const diskPct = h.disk ? Math.round((1 - h.disk.freeBytes / h.disk.totalBytes) * 100) : null;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Callout tone={h.status === 'ok' ? 'success' : 'warning'} className="flex-1">
          {h.status === 'ok'
            ? 'All systems normal.'
            : 'Something needs attention: a pending migration or a failed job. See below.'}
          {h.app.maintenance ? ' Maintenance mode is ON.' : ''}
        </Callout>
        <Button
          variant="secondary"
          size="sm"
          leftIcon={RefreshCw}
          loading={q.isFetching}
          onClick={() => q.refetch()}
        >
          Refresh
        </Button>
      </div>
      {run.error && <Callout tone="danger">{run.error.message}</Callout>}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Database"
          value={`${h.database.latencyMs} ms`}
          hint={`MySQL ${String(h.database.version).split('-')[0]} · ${h.database.migrations.applied} migrations`}
        />
        <StatCard
          label="Disk used"
          value={diskPct == null ? '—' : `${diskPct}%`}
          hint={
            h.disk
              ? `${fmtBytes(h.disk.freeBytes)} free of ${fmtBytes(h.disk.totalBytes)}`
              : 'Unavailable'
          }
        />
        <StatCard
          label="Messages (24 h)"
          value={h.messages24h.total.toLocaleString()}
          hint={`${h.messages24h.failed} failed · mail ${h.app.mailDriver} · SMS ${h.app.smsDriver}`}
        />
        <StatCard
          label="App"
          value={fmtUptime(h.app.uptimeSeconds)}
          hint={`${h.app.environment} · Node ${h.app.node} · ${h.app.memoryMb} MB`}
        />
      </div>
      {h.database.migrations.pending.length > 0 && (
        <Callout tone="warning" title="Pending migrations">
          {h.database.migrations.pending.join(', ')}
        </Callout>
      )}
      <Card as="section" aria-labelledby="jobs-h" className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 id="jobs-h" className="font-heading text-xl font-semibold">
            Background jobs
          </h2>
          <p className="text-sm text-muted">
            Scheduler {h.app.scheduler ? 'running' : 'off on this server'}
          </p>
        </div>
        <DataTable
          wide
          rowKey="name"
          caption="Background jobs"
          columns={[
            {
              key: 'name',
              header: 'Job',
              primary: true,
              render: (j) => (
                <span>
                  <span className="font-mono text-sm">{j.name}</span>
                  {j.every && <span className="block text-sm text-muted">{j.every}</span>}
                </span>
              ),
            },
            {
              key: 'last',
              header: 'Last run',
              render: (j) =>
                j.lastRun ? (
                  <span className="flex flex-wrap items-center gap-2">
                    <Badge tone={JOB_TONE[j.lastRun.status] || 'neutral'}>{j.lastRun.status}</Badge>
                    <span className="text-sm">{formatLagos(j.lastRun.startedAt)}</span>
                  </span>
                ) : (
                  <span className="text-muted">Never</span>
                ),
            },
            {
              key: 'ms',
              header: 'Took',
              align: 'right',
              render: (j) => (j.lastRun?.ms != null ? `${j.lastRun.ms} ms` : '—'),
            },
            {
              key: 'fails',
              header: 'Failures (24 h)',
              align: 'right',
              render: (j) => (
                <span
                  className={j.failures24h ? 'text-danger' : undefined}
                  title={j.lastError?.message || undefined}
                >
                  {j.failures24h}
                </span>
              ),
            },
            ...(can('settings.manage')
              ? [
                  {
                    key: 'run',
                    header: <span className="sr-only">Run</span>,
                    align: 'right',
                    render: (j) => (
                      <Button
                        size="sm"
                        variant="secondary"
                        leftIcon={Play}
                        loading={running === j.name}
                        disabled={Boolean(running)}
                        onClick={() => run.run(j.name)}
                        aria-label={`Run ${j.name} now`}
                      >
                        Run now
                      </Button>
                    ),
                  },
                ]
              : []),
          ]}
          rows={h.jobs}
        />
      </Card>
      <Card as="section" aria-labelledby="prov-h" className="space-y-3">
        <h2 id="prov-h" className="font-heading text-xl font-semibold">
          Providers
        </h2>
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {Object.entries(h.providers).map(([k, p]) => (
            <li
              key={k}
              className="flex items-center justify-between gap-3 rounded-xl border border-line px-4 py-3"
            >
              <span>{PROVIDER_LABEL[k] || k}</span>
              <Badge tone={p.configured ? 'success' : 'neutral'}>
                {p.configured ? (p.mode === 'test' ? 'Test' : 'On') : 'Off'}
                {p.source === 'env' ? ' · .env' : ''}
              </Badge>
            </li>
          ))}
        </ul>
        {can('integrations.manage') && (
          <Link to="/admin/settings/integrations" className="text-sm text-primary hover:underline">
            Manage keys
          </Link>
        )}
      </Card>
    </div>
  );
}

export default function System() {
  useDocumentMeta('Audit & system | Admin');
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'health' ? 'health' : 'audit';
  if (!can('audit.read')) return <NoPermission />;
  return (
    <AdminPage
      title="Audit & system"
      description="Every staff action is recorded here. Entries can’t be edited or deleted."
    >
      <Tabs
        label="Audit and system"
        value={tab}
        onChange={(v) => setParams(v === 'audit' ? {} : { tab: v })}
        tabs={TABS}
      />
      <div role="tabpanel" aria-label={TABS.find((t) => t.value === tab).label}>
        {tab === 'audit' ? <AuditLog /> : <Health />}
      </div>
    </AdminPage>
  );
}

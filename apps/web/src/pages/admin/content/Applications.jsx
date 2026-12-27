import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, Download, Mail, Phone, ExternalLink } from 'lucide-react';
import {
  Card,
  Button,
  Input,
  Select,
  Badge,
  STATUS_TONE,
  Callout,
  DataTable,
  Drawer,
  useToast,
} from '../../../components/ui/index.js';
import {
  AdminPage,
  Facts,
  Pagination,
  TextArea,
  useDebounced,
} from '../../../components/admin/kit.jsx';
import { useCan, NoPermission } from '../../../components/admin/AdminGate.jsx';
import { api, apiDownload } from '../../../lib/api.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { formatLagos } from '../../../lib/wallet.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';

export const APPLICATION_STATUSES = [
  ['new', 'New'],
  ['reviewing', 'Reviewing'],
  ['shortlisted', 'Shortlisted'],
  ['interview', 'Interview'],
  ['rejected', 'Not selected'],
  ['hired', 'Hired'],
];
/** Inside Career & Jobs: no page heading of its own. */
const Embedded = ({ children }) => <div className="space-y-5">{children}</div>;

const label = (s) => APPLICATION_STATUSES.find(([k]) => k === s)?.[1] || s;

/** Admin › Job applications: people applying for openings on /careers, with their CVs. */
export default function Applications({ embedded = false }) {
  useDocumentMeta(embedded ? 'Career & Jobs | Admin' : 'Job applications | Admin');
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(null);
  const job = params.get('job') || '';
  const status = params.get('status') || '';
  const allowed = can('careers.applications');
  const jobs = useQuery({
    queryKey: ['admin', 'careers'],
    queryFn: () => api('/admin/careers'),
    enabled: allowed && can('content.manage'),
  });
  const list = useQuery({
    queryKey: ['admin', 'applications', job, status, q, page],
    queryFn: () =>
      api(
        `/admin/careers/applications?${new URLSearchParams({
          ...(job && { job }),
          ...(status && { status }),
          ...(q && { q }),
          page: String(page),
        })}`,
      ),
    placeholderData: (p) => p,
    enabled: allowed,
  });
  if (!allowed) return <NoPermission />;
  const setFilter = (k, v) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
    setPage(1);
  };
  const counts = list.data?.counts || {};
  const columns = [
    {
      key: 'name',
      header: 'Applicant',
      primary: true,
      render: (a) => (
        <button
          type="button"
          onClick={() => setOpen(a.id)}
          className="block min-w-0 text-left hover:text-primary"
        >
          <span className="block truncate font-medium">{a.fullName}</span>
          <span className="block truncate text-xs text-muted">{a.email}</span>
        </button>
      ),
    },
    { key: 'job', header: 'Role', render: (a) => <span className="text-sm">{a.job.title}</span> },
    {
      key: 'date',
      header: 'Applied',
      hideOnMobile: true,
      render: (a) => <span className="text-sm text-muted">{formatLagos(a.createdAt)}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (a) => <Badge tone={STATUS_TONE[a.status] || 'neutral'}>{label(a.status)}</Badge>,
    },
  ];
  const Wrap = embedded ? Embedded : AdminPage;
  return (
    <Wrap
      title="Job applications"
      description="People who applied on the careers page. CVs open here and are never emailed."
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <Input
          label="Search"
          placeholder="Name or email"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <Select
          label="Role"
          options={[
            { value: '', label: 'All roles' },
            ...(jobs.data?.items || []).map((j) => ({ value: String(j.id), label: j.title })),
          ]}
          value={job}
          onChange={(e) => setFilter('job', e.target.value)}
        />
        <Select
          label="Status"
          options={[
            { value: '', label: 'Any status' },
            ...APPLICATION_STATUSES.map(([value, l]) => ({
              value,
              label: `${l}${counts[value] ? ` (${counts[value]})` : ''}`,
            })),
          ]}
          value={status}
          onChange={(e) => setFilter('status', e.target.value)}
        />
      </div>
      {list.isError && <Callout tone="danger">{list.error.message}</Callout>}
      <Card padded={false} className="p-4">
        <DataTable
          caption="Job applications"
          columns={columns}
          rows={list.data?.items || []}
          loading={list.isPending}
          empty={{
            title: 'No applications yet',
            description: 'Turn on “Application form on the site” for a listing in Career & Jobs.',
          }}
        />
        {list.data && (
          <Pagination page={page} pageSize={25} total={list.data.total} onPage={setPage} />
        )}
      </Card>
      <ApplicationDrawer id={open} onClose={() => setOpen(null)} />
    </Wrap>
  );
}

function ApplicationDrawer({ id, onClose }) {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({
    queryKey: ['admin', 'application', id],
    queryFn: () => api(`/admin/careers/applications/${id}`),
    enabled: Boolean(id),
  });
  const a = q.data;
  const [status, setStatus] = useState('');
  const [notes, setNotes] = useState('');
  useEffect(() => {
    if (a) {
      setStatus(a.status);
      setNotes(a.notes || '');
    }
  }, [a]);
  const save = useSubmit(async () => {
    const out = await api(`/admin/careers/applications/${id}`, {
      method: 'PUT',
      body: { status, notes },
    });
    qc.setQueryData(['admin', 'application', id], out);
    qc.invalidateQueries({ queryKey: ['admin', 'applications'] });
    qc.invalidateQueries({ queryKey: ['admin', 'careers'] });
    toast.success('Saved.');
  });
  const cv = useSubmit(() =>
    apiDownload(`/admin/careers/applications/${id}/cv?download=1`, 'cv.pdf'),
  );
  return (
    <Drawer
      open={Boolean(id)}
      onClose={onClose}
      title={a ? a.fullName : 'Application'}
      side="right"
      width="w-[min(480px,100vw)]"
    >
      {!a ? (
        <p className="text-muted">Loading…</p>
      ) : (
        <div className="space-y-5">
          <p className="text-sm text-muted">
            {a.job.title} · applied {formatLagos(a.createdAt)}
          </p>
          <Facts
            items={[
              [
                'Email',
                <a
                  key="e"
                  href={`mailto:${a.email}`}
                  className="inline-flex items-center gap-1 text-primary"
                >
                  <Mail className="h-4 w-4" aria-hidden /> {a.email}
                </a>,
              ],
              [
                'Phone',
                <a
                  key="p"
                  href={`tel:${a.phone.replace(/[^\d+]/g, '')}`}
                  className="inline-flex items-center gap-1 text-primary"
                >
                  <Phone className="h-4 w-4" aria-hidden /> {a.phone}
                </a>,
              ],
              ['Location', a.location || '—'],
              [
                'Link',
                a.link ? (
                  <a
                    key="l"
                    href={a.link}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="inline-flex items-center gap-1 break-all text-primary"
                  >
                    {a.link} <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    <span className="sr-only">(opens in a new tab)</span>
                  </a>
                ) : (
                  '—'
                ),
              ],
            ]}
          />
          {a.cv && (
            <div className="flex items-center gap-3 rounded-input border border-line p-3">
              <FileText className="h-5 w-5 shrink-0 text-primary" aria-hidden />
              <span className="min-w-0 flex-1 truncate text-sm">{a.cv.name}</span>
              <Button
                size="sm"
                variant="secondary"
                leftIcon={Download}
                loading={cv.pending}
                onClick={() => cv.run()}
              >
                Download CV
              </Button>
            </div>
          )}
          {cv.error && <Callout tone="danger">{cv.error.message}</Callout>}
          {a.coverLetter && (
            <div>
              <p className="text-sm font-medium">Cover note</p>
              <p className="mt-1 whitespace-pre-line text-sm text-muted">{a.coverLetter}</p>
            </div>
          )}
          <div className="space-y-4 border-t border-line pt-4">
            <Select
              label="Status"
              options={APPLICATION_STATUSES.map(([value, l]) => ({ value, label: l }))}
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            />
            <TextArea
              label="Team notes"
              hint="Only staff see these."
              rows={4}
              maxLength={5000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
            {save.error && <Callout tone="danger">{save.error.message}</Callout>}
            <Button loading={save.pending} onClick={() => save.run()}>
              Save
            </Button>
          </div>
        </div>
      )}
    </Drawer>
  );
}

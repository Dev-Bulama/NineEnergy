import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ExternalLink, Pencil, Plus, Trash2, Users } from 'lucide-react';
import {
  Badge,
  Button,
  Callout,
  Card,
  EmptyState,
  Input,
  Modal,
  Select,
  Skeleton,
  Toggle,
  useToast,
} from '../../../components/ui/index.js';
import { ActionModal, TextArea } from '../../../components/admin/kit.jsx';
import { api } from '../../../lib/api.js';
import {
  EMPLOYMENT_TYPES,
  LEVELS,
  employmentLabel,
  formatDay,
  levelLabel,
} from '../../../lib/careers.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';

const EMPTY = {
  title: '',
  department: '',
  location: 'Abuja, Nigeria',
  employmentType: 'full_time',
  level: '',
  summary: '',
  description: '',
  applyEmail: '',
  applyUrl: '',
  closesOn: '',
  applyOnSite: true,
  isPublished: false,
};
const TYPES = EMPLOYMENT_TYPES.map(([value, label]) => ({ value, label }));
const LEVEL_OPTIONS = [
  { value: '', label: 'Not set' },
  ...LEVELS.map(([value, label]) => ({ value, label })),
];

function OpeningForm({ opening, departments, onClose, onSaved }) {
  const [f, setF] = useState(EMPTY);
  useEffect(() => {
    if (opening)
      setF(
        opening === 'new'
          ? EMPTY
          : {
              ...opening,
              applyEmail: opening.applyEmail || '',
              applyUrl: opening.applyUrl || '',
              closesOn: opening.closesOn || '',
              level: opening.level || '',
              applyOnSite: opening.applyOnSite !== false,
            },
      );
  }, [opening]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = useSubmit(async () => {
    const body = {
      title: f.title,
      department: f.department,
      location: f.location,
      employmentType: f.employmentType,
      level: f.level,
      summary: f.summary,
      description: f.description,
      applyEmail: f.applyEmail,
      applyUrl: f.applyUrl,
      closesOn: f.closesOn,
      applyOnSite: f.applyOnSite,
      isPublished: f.isPublished,
    };
    const out =
      opening === 'new'
        ? await api('/admin/careers', { method: 'POST', body })
        : await api(`/admin/careers/${opening.id}`, { method: 'PUT', body });
    onSaved(out);
    onClose();
  });
  const err = save.fields;
  return (
    <Modal
      open={Boolean(opening)}
      onClose={() => !save.pending && onClose()}
      title={opening === 'new' ? 'Create job listing' : 'Edit job listing'}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.pending}>
            Cancel
          </Button>
          <Button loading={save.pending} onClick={() => save.run()}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {save.error && !Object.keys(err).length && (
          <Callout tone="danger">{save.error.message}</Callout>
        )}
        <Input
          label="Job title"
          required
          maxLength={150}
          value={f.title}
          error={err.title}
          onChange={set('title')}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Department"
            required
            maxLength={80}
            list="career-departments"
            value={f.department}
            error={err.department}
            hint="e.g. Engineering, Operations"
            onChange={set('department')}
          />
          <datalist id="career-departments">
            {departments.map((d) => (
              <option key={d} value={d} />
            ))}
          </datalist>
          <Select
            label="Type"
            required
            options={TYPES}
            value={f.employmentType}
            error={err.employmentType}
            onChange={set('employmentType')}
          />
          <Select
            label="Experience level"
            options={LEVEL_OPTIONS}
            value={f.level}
            error={err.level}
            onChange={set('level')}
          />
          <Input
            label="Location"
            required
            maxLength={120}
            value={f.location}
            error={err.location}
            hint="e.g. Abuja (hybrid), Remote in Nigeria"
            onChange={set('location')}
          />
          <Input
            label="Closing date"
            type="date"
            value={f.closesOn}
            error={err.closesOn}
            hint="Optional. Hidden from the site after this day."
            onChange={set('closesOn')}
          />
        </div>
        <TextArea
          label="Summary"
          required
          rows={2}
          maxLength={300}
          value={f.summary}
          error={err.summary}
          hint="One or two sentences shown in the list of roles."
          onChange={set('summary')}
        />
        <TextArea
          label="Description"
          required
          rows={10}
          maxLength={8000}
          value={f.description}
          error={err.description}
          hint="Leave a blank line between paragraphs. Start a line with “- ” for a bullet point."
          onChange={set('description')}
        />
        <fieldset className="space-y-4 rounded-input border border-line p-4">
          <legend className="px-1 text-[15px] font-medium">How people apply</legend>
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-[15px] font-medium">Application form on the site</p>
              <p className="text-sm text-muted">
                People fill in their details and attach a CV (PDF). Read them in Job applications.
              </p>
            </div>
            <Toggle
              label="Application form on the site"
              checked={f.applyOnSite}
              onChange={(v) => setF({ ...f, applyOnSite: v })}
            />
          </div>
          <p className="text-sm text-muted">
            {f.applyOnSite
              ? 'Optional: an email address is told about each new application (CVs stay on the site).'
              : 'Add an email address, a link to an application form, or both (the link is used first).'}
          </p>
          <Input
            label="Application email"
            type="email"
            maxLength={190}
            value={f.applyEmail}
            error={err.applyEmail}
            placeholder="careers@thenineenergy.com"
            onChange={set('applyEmail')}
          />
          <Input
            label="Application link"
            type="url"
            maxLength={500}
            value={f.applyUrl}
            error={err.applyUrl}
            placeholder="https://"
            onChange={set('applyUrl')}
          />
        </fieldset>
        <div className="flex items-center justify-between gap-4">
          <p className="text-[15px] font-medium">Show on the careers page</p>
          <Toggle
            label="Show on the careers page"
            checked={f.isPublished}
            onChange={(v) => setF({ ...f, isPublished: v })}
          />
        </div>
      </div>
    </Modal>
  );
}

/** Admin › Career & Jobs › Job listings: openings on /careers, in the order shown. */
export default function Careers({ onApplications }) {
  useDocumentMeta('Career & Jobs | Admin');
  const [search, setSearch] = useState('');
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['admin', 'careers'], queryFn: () => api('/admin/careers') });
  const [editing, setEditing] = useState(null);
  const [action, setAction] = useState(null);
  const items = q.data?.items || [];
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['admin', 'careers'] });
    qc.invalidateQueries({ queryKey: ['careers'] });
    qc.invalidateQueries({ queryKey: ['career'] });
  };
  const reorder = useSubmit(async (ids) => {
    const out = await api('/admin/careers/order', { method: 'POST', body: { ids } });
    qc.setQueryData(['admin', 'careers'], out);
    qc.invalidateQueries({ queryKey: ['careers'] });
  });
  const move = (i, d) => {
    const ids = items.map((x) => x.id);
    [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
    reorder.run(ids);
  };
  const departments = [...new Set(items.map((x) => x.department))];
  const term = search.trim().toLowerCase();
  const shown = term
    ? items.filter((o) =>
        [o.title, o.department, o.location].some((v) => v.toLowerCase().includes(term)),
      )
    : items;
  const live = items.filter((x) => x.isPublished && x.isOpen).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[15px] text-muted">
          {live} of {items.length} openings on the{' '}
          <a
            href="/careers"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline"
          >
            careers page
            <ExternalLink className="h-3.5 w-3.5" aria-hidden />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
          , in this order.
        </p>
        <Button leftIcon={Plus} onClick={() => setEditing('new')}>
          Create job listing
        </Button>
      </div>
      {q.isError && <Callout tone="danger">We couldn’t load the openings.</Callout>}
      {reorder.error && <Callout tone="danger">{reorder.error.message}</Callout>}
      {!q.data ? (
        <Skeleton className="h-64" />
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            title="No openings yet"
            description="Add a role and turn on “Show on the careers page” when it’s ready."
          />
        </Card>
      ) : (
        <Card padded={false}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4">
            <h2 className="font-heading text-lg font-semibold">Job listings</h2>
            <div className="w-full sm:w-64">
              <Input
                aria-label="Search listings"
                type="search"
                placeholder="Search listings…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>
          {shown.length === 0 && (
            <p className="p-4 text-[15px] text-muted">No listings match “{search}”.</p>
          )}
          <ol className="divide-y divide-line" aria-label="Openings">
            {shown.map((o) => {
              const i = items.indexOf(o);
              return (
                <li key={o.id} className="flex flex-wrap items-start gap-3 p-4 sm:flex-nowrap">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="info">{o.department}</Badge>
                      <Badge tone="neutral">{employmentLabel(o.employmentType)}</Badge>
                      {o.level && <Badge tone="neutral">{levelLabel(o.level)}</Badge>}
                      {!o.isPublished ? (
                        <Badge tone="neutral">Hidden</Badge>
                      ) : !o.isOpen ? (
                        <Badge tone="warning">Closed {formatDay(o.closesOn)}</Badge>
                      ) : (
                        <Badge tone="success">Live</Badge>
                      )}
                    </div>
                    <p className="mt-2 font-medium [overflow-wrap:anywhere]">{o.title}</p>
                    <p className="mt-1 text-sm text-muted">{o.location}</p>
                    {o.applications?.total > 0 && (
                      <Link
                        to={`/admin/careers?tab=applications&job=${o.id}`}
                        className="mt-1 inline-block text-sm font-medium text-primary underline-offset-4 hover:underline"
                      >
                        {o.applications.total}{' '}
                        {o.applications.total === 1 ? 'application' : 'applications'}
                        {o.applications.new ? ` · ${o.applications.new} new` : ''}
                      </Link>
                    )}
                  </div>
                  <div className="flex w-full flex-wrap items-center justify-end gap-1 sm:w-auto sm:shrink-0">
                    {o.closesOn && (
                      <p className="mr-2 text-right text-sm">
                        <span className="block">{formatDay(o.closesOn)}</span>
                        <span className="block text-xs text-muted">Deadline</span>
                      </p>
                    )}
                    {onApplications && (
                      <Button
                        size="sm"
                        variant="secondary"
                        leftIcon={Users}
                        aria-label={`Applications for “${o.title}”`}
                        onClick={() => onApplications(o.id)}
                      >
                        Applications
                      </Button>
                    )}
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Move “${o.title}” up`}
                      disabled={i === 0 || Boolean(term) || reorder.pending}
                      onClick={() => move(i, -1)}
                    >
                      <ArrowUp className="h-4 w-4" aria-hidden />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Move “${o.title}” down`}
                      disabled={i === items.length - 1 || Boolean(term) || reorder.pending}
                      onClick={() => move(i, 1)}
                    >
                      <ArrowDown className="h-4 w-4" aria-hidden />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Edit “${o.title}”`}
                      onClick={() => setEditing(o)}
                    >
                      <Pencil className="h-4 w-4" aria-hidden />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Delete “${o.title}”`}
                      onClick={() =>
                        setAction({
                          title: 'Delete this opening?',
                          body: o.applications?.total
                            ? `${o.title} has applications, so it can’t be deleted. Turn off “Show on the careers page” instead.`
                            : `${o.title}. Its page stops working straight away.`,
                          cta: 'Delete',
                          tone: 'danger',
                          run: () => api(`/admin/careers/${o.id}`, { method: 'DELETE' }),
                        })
                      }
                    >
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ol>
        </Card>
      )}
      <OpeningForm
        opening={editing}
        departments={departments}
        onClose={() => setEditing(null)}
        onSaved={() => {
          refresh();
          toast.success('Opening saved');
        }}
      />
      <ActionModal
        action={action}
        onClose={() => setAction(null)}
        onDone={() => {
          refresh();
          toast.success('Opening deleted');
        }}
      />
    </div>
  );
}

import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ExternalLink, Plus, Trash2 } from 'lucide-react';
import {
  Badge,
  Button,
  Callout,
  Card,
  Input,
  Select,
  Skeleton,
  Toggle,
  useToast,
} from '../../../components/ui/index.js';
import { TextArea } from '../../../components/admin/kit.jsx';
import RichBlocks from '../../../components/public/RichBlocks.jsx';
import { api } from '../../../lib/api.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { formatLagos } from '../../../lib/wallet.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';

const PATHS = {
  about: '/about',
  terms: '/terms',
  privacy: '/privacy',
  'refund-policy': '/refund-policy',
};
const LEGAL = new Set(['terms', 'privacy', 'refund-policy']);
const BLOCK_TYPES = [
  { value: 'h2', label: 'Heading' },
  { value: 'h3', label: 'Subheading' },
  { value: 'p', label: 'Paragraph' },
  { value: 'ul', label: 'Bulleted list' },
  { value: 'ol', label: 'Numbered list' },
  { value: 'notice', label: 'Notice box' },
];
const isList = (t) => t === 'ul' || t === 'ol';

// Lists are edited one item per line.
const toForm = (p) => ({
  title: p.title,
  seoTitle: p.seoTitle || '',
  seoDescription: p.seoDescription || '',
  isPublished: p.isPublished,
  body: p.body.map((b) => (isList(b.type) ? { type: b.type, text: b.items.join('\n') } : b)),
});
const toBody = (f) => ({
  title: f.title,
  seoTitle: f.seoTitle || null,
  seoDescription: f.seoDescription || null,
  isPublished: f.isPublished,
  body: f.body.map((b) =>
    isList(b.type)
      ? {
          type: b.type,
          items: b.text
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
        }
      : { type: b.type, text: b.text },
  ),
});

function PageEditor({ slug }) {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({
    queryKey: ['admin', 'cms-page', slug],
    queryFn: () => api(`/admin/cms/pages/${slug}`),
  });
  const [form, setForm] = useState(null);
  useEffect(() => {
    if (q.data) setForm(toForm(q.data));
  }, [q.data]);
  const save = useSubmit(async () => {
    const out = await api(`/admin/cms/pages/${slug}`, { method: 'PUT', body: toBody(form) });
    qc.setQueryData(['admin', 'cms-page', slug], out);
    qc.invalidateQueries({ queryKey: ['admin', 'cms'] });
    qc.invalidateQueries({ queryKey: ['page', slug] });
    toast.success('Page saved');
  });
  if (q.isError) return <Callout tone="danger">We couldn’t load this page.</Callout>;
  if (!form) return <Skeleton className="h-96" />;
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const setBlock = (i, patch) =>
    set({ body: form.body.map((b, j) => (j === i ? { ...b, ...patch } : b)) });
  const move = (i, d) => {
    const body = [...form.body];
    [body[i], body[i + d]] = [body[i + d], body[i]];
    set({ body });
  };
  const err = save.fields;
  const legal = LEGAL.has(slug);
  const preview = toBody(form).body;
  const draftNotice = form.body.some((b) => b.type === 'notice');

  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <Card className="min-w-0 space-y-5">
        {legal && (
          <Callout tone="warning" title="Legal text">
            Have your legal adviser approve changes to this page before you publish them.
            {draftNotice && ' Remove the draft notice once the final text is in.'}
          </Callout>
        )}
        {save.error && (
          <Callout tone="danger">
            {Object.values(err).filter(Boolean)[0] || save.error.message}
          </Callout>
        )}
        <Input
          label="Title"
          required
          maxLength={200}
          value={form.title}
          error={err.title}
          onChange={(e) => set({ title: e.target.value })}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Search title"
            maxLength={200}
            value={form.seoTitle}
            hint="Shown in browser tabs and search results."
            onChange={(e) => set({ seoTitle: e.target.value })}
          />
          <TextArea
            label="Search description"
            maxLength={320}
            rows={2}
            value={form.seoDescription}
            onChange={(e) => set({ seoDescription: e.target.value })}
          />
        </div>
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[15px] font-medium">Published</p>
            <p className="text-sm text-muted">
              {legal ? 'Legal pages always stay published.' : 'Off hides the page from the site.'}
            </p>
          </div>
          <Toggle
            label="Published"
            checked={form.isPublished}
            disabled={legal}
            onChange={(v) => set({ isPublished: v })}
          />
        </div>

        <fieldset className="space-y-3">
          <legend className="mb-1 font-heading text-lg font-semibold">Content</legend>
          {err.body && (
            <p role="alert" className="text-sm text-danger">
              {err.body}
            </p>
          )}
          <ol className="space-y-3">
            {form.body.map((b, i) => (
              <li key={i} className="space-y-3 rounded-card border border-line bg-surface-2/40 p-4">
                <div className="flex flex-wrap items-end gap-2">
                  <Select
                    label={`Block ${i + 1} type`}
                    className="min-w-[12rem] flex-1"
                    value={b.type}
                    onChange={(e) => setBlock(i, { type: e.target.value })}
                    options={BLOCK_TYPES}
                  />
                  <div className="flex gap-1">
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Move block ${i + 1} up`}
                      disabled={i === 0}
                      onClick={() => move(i, -1)}
                    >
                      <ArrowUp className="h-4 w-4" aria-hidden />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Move block ${i + 1} down`}
                      disabled={i === form.body.length - 1}
                      onClick={() => move(i, 1)}
                    >
                      <ArrowDown className="h-4 w-4" aria-hidden />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Remove block ${i + 1}`}
                      onClick={() => set({ body: form.body.filter((_, j) => j !== i) })}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </Button>
                  </div>
                </div>
                <TextArea
                  label={
                    isList(b.type) ? `Block ${i + 1} items (one per line)` : `Block ${i + 1} text`
                  }
                  rows={isList(b.type) || b.type === 'p' ? 4 : 2}
                  value={b.text}
                  error={err[`body.${i}.text`] || err[`body.${i}.items`]}
                  onChange={(e) => setBlock(i, { text: e.target.value })}
                />
              </li>
            ))}
          </ol>
          <Button
            size="sm"
            variant="secondary"
            leftIcon={Plus}
            onClick={() => set({ body: [...form.body, { type: 'p', text: '' }] })}
          >
            Add block
          </Button>
        </fieldset>
        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-line pt-4">
          <p className="mr-auto text-sm text-muted">Last changed {formatLagos(q.data.updatedAt)}</p>
          <Button loading={save.pending} onClick={() => save.run()}>
            Save and publish
          </Button>
        </div>
      </Card>
      <Card className="min-w-0 space-y-4 xl:sticky xl:top-24 xl:self-start">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-heading text-lg font-semibold">Preview</h2>
          <a
            href={PATHS[slug] || '/'}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline"
          >
            Open page <ExternalLink className="h-4 w-4" aria-hidden />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </div>
        <div
          tabIndex={0}
          role="region"
          aria-label="Page preview"
          className="max-h-[70vh] overflow-y-auto rounded-input border border-line p-5 focus-visible:ring-2 focus-visible:ring-primary/60"
        >
          <p className="mb-4 font-heading text-3xl font-bold">{form.title}</p>
          <RichBlocks blocks={preview} />
        </div>
      </Card>
    </div>
  );
}

/** Admin › Content › Pages: About and the legal pages. */
export default function CmsPages() {
  useDocumentMeta('Pages | Admin');
  const q = useQuery({ queryKey: ['admin', 'cms'], queryFn: () => api('/admin/cms') });
  const [slug, setSlug] = useState('about');
  if (q.isError) return <Callout tone="danger">We couldn’t load the pages.</Callout>;
  if (!q.data) return <Skeleton className="h-96" />;
  return (
    <div className="space-y-5">
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Pages">
        {q.data.pages.map((p) => (
          <li key={p.slug}>
            <button
              type="button"
              aria-pressed={slug === p.slug}
              onClick={() => setSlug(p.slug)}
              className={`w-full rounded-card border p-4 text-left transition-colors ${
                slug === p.slug
                  ? 'border-primary bg-primary/10'
                  : 'border-line hover:bg-white/[0.03]'
              }`}
            >
              <span className="block font-medium">{p.title}</span>
              <span className="mt-1 block text-sm text-muted">{PATHS[p.slug] || `/${p.slug}`}</span>
              <span className="mt-2 flex flex-wrap gap-1.5">
                {!p.isPublished && <Badge tone="neutral">Hidden</Badge>}
                {p.hasDraftNotice && <Badge tone="warning">Draft text</Badge>}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <PageEditor key={slug} slug={slug} />
    </div>
  );
}

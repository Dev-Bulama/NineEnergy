import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, RotateCcw } from 'lucide-react';
import { Button, Callout, Card, Select, Skeleton, useToast } from '../../../components/ui/index.js';
import { ActionModal } from '../../../components/admin/kit.jsx';
import { api } from '../../../lib/api.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { formatLagos } from '../../../lib/wallet.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';
import ShapeEditor from './ShapeEditor.jsx';

export const BLOCKS = {
  'landing.hero': ['Landing page', 'Hero (top of the page)', '/'],
  'landing.services': ['Landing page', 'Service cards', '/'],
  'landing.trust': ['Landing page', 'Trust bar', '/'],
  'landing.steps': ['Landing page', 'How it works', '/'],
  'landing.why': ['Landing page', 'Why choose us', '/'],
  'landing.testimonials': ['Landing page', 'Testimonials', '/'],
  'services.pages': ['Service pages', 'Service pages (/services/…)', '/services'],
  'footer.links': ['Footer', 'Footer links', '/'],
};

/** Admin › Content › Site text: the words and links on the landing page, service pages, footer. */
export default function SiteText() {
  useDocumentMeta('Site text | Admin');
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['admin', 'cms'], queryFn: () => api('/admin/cms') });
  const [key, setKey] = useState('landing.hero');
  const [draft, setDraft] = useState(null);
  const [action, setAction] = useState(null);
  const block = q.data?.blocks.find((b) => b.key === key);

  useEffect(() => {
    if (block) setDraft(structuredClone(block.content));
  }, [block]);

  const save = useSubmit(async () => {
    const out = await api(`/admin/cms/blocks/${key}`, {
      method: 'PUT',
      body: { content: draft },
    });
    qc.setQueryData(['admin', 'cms'], (d) => ({
      ...d,
      blocks: d.blocks.map((b) => (b.key === key ? out : b)),
    }));
    qc.invalidateQueries({ queryKey: ['blocks'] });
    toast.success('Saved. It’s on the site now.');
  });

  if (q.isError) return <Callout tone="danger">We couldn’t load the site text.</Callout>;
  if (!q.data || !draft) return <Skeleton className="h-96" />;
  const [group, title, href] = BLOCKS[key] || ['', key, '/'];
  const dirty = JSON.stringify(draft) !== JSON.stringify(block.content);
  const options = Object.entries(BLOCKS).map(([value, [g, label]]) => ({
    value,
    label: `${g}: ${label}`,
  }));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <Select
          label="Section"
          className="w-full max-w-md"
          value={key}
          onChange={(e) => {
            if (dirty && !window.confirm('Discard your unsaved changes?')) return;
            save.setFields({});
            setKey(e.target.value);
          }}
          options={options}
        />
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline"
        >
          View on the site <ExternalLink className="h-4 w-4" aria-hidden />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      </div>
      <Card className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm text-muted">{group}</p>
            <h2 className="font-heading text-xl font-semibold">{title}</h2>
            <p className="text-sm text-muted">
              {block.updatedAt ? `Last changed ${formatLagos(block.updatedAt)}` : 'Default text'}
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            leftIcon={RotateCcw}
            onClick={() =>
              setAction({
                title: `Reset “${title}”?`,
                body: 'It goes back to the text the site shipped with. You can’t undo this, but the audit log keeps the old version.',
                cta: 'Reset',
                tone: 'danger',
                run: () => api(`/admin/cms/blocks/${key}/reset`, { method: 'POST' }),
              })
            }
          >
            Reset to default
          </Button>
        </div>
        {save.error && !Object.keys(save.fields).length && (
          <Callout tone="danger">{save.error.message}</Callout>
        )}
        {Object.keys(save.fields).length > 0 && (
          <Callout tone="danger" title="Check the highlighted fields">
            {Object.values(save.fields).filter(Boolean)[0]}
          </Callout>
        )}
        <ShapeEditor
          value={draft}
          onChange={setDraft}
          path={key}
          errors={save.fields}
          templates={q.data.templates}
        />
        <div className="sticky bottom-0 -mx-6 -mb-6 flex flex-wrap items-center justify-end gap-3 rounded-b-card border-t border-line bg-surface-1/95 px-6 py-4 backdrop-blur">
          {dirty && <span className="mr-auto text-sm text-warning">Unsaved changes</span>}
          <Button
            variant="secondary"
            disabled={!dirty || save.pending}
            onClick={() => {
              save.setFields({});
              setDraft(structuredClone(block.content));
            }}
          >
            Discard
          </Button>
          <Button loading={save.pending} disabled={!dirty} onClick={() => save.run()}>
            Save and publish
          </Button>
        </div>
      </Card>
      <ActionModal
        action={action}
        onClose={() => setAction(null)}
        onDone={() => {
          qc.invalidateQueries({ queryKey: ['admin', 'cms'] });
          qc.invalidateQueries({ queryKey: ['blocks'] });
          toast.success('Reset to the default');
        }}
      />
    </div>
  );
}

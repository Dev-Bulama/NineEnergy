import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react';
import {
  Badge,
  Button,
  Callout,
  Card,
  Input,
  Modal,
  Skeleton,
  Toggle,
  useToast,
} from '../../../components/ui/index.js';
import { ActionModal, TextArea } from '../../../components/admin/kit.jsx';
import { api } from '../../../lib/api.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';

const EMPTY = { category: 'General', question: '', answer: '', isPublished: true };

function FaqForm({ faq, categories, onClose, onSaved }) {
  const [f, setF] = useState(EMPTY);
  useEffect(() => {
    if (faq) setF(faq === 'new' ? EMPTY : faq);
  }, [faq]);
  const save = useSubmit(async () => {
    const body = {
      category: f.category,
      question: f.question,
      answer: f.answer,
      isPublished: f.isPublished,
    };
    const out =
      faq === 'new'
        ? await api('/admin/faqs', { method: 'POST', body })
        : await api(`/admin/faqs/${faq.id}`, { method: 'PUT', body });
    onSaved(out);
    onClose();
  });
  const err = save.fields;
  return (
    <Modal
      open={Boolean(faq)}
      onClose={() => !save.pending && onClose()}
      title={faq === 'new' ? 'Add a question' : 'Edit question'}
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
          label="Category"
          required
          maxLength={80}
          list="faq-categories"
          value={f.category}
          error={err.category}
          hint="Pick one that exists so questions group together."
          onChange={(e) => setF({ ...f, category: e.target.value })}
        />
        <datalist id="faq-categories">
          {categories.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        <Input
          label="Question"
          required
          maxLength={300}
          value={f.question}
          error={err.question}
          onChange={(e) => setF({ ...f, question: e.target.value })}
        />
        <TextArea
          label="Answer"
          required
          rows={5}
          maxLength={4000}
          value={f.answer}
          error={err.answer}
          onChange={(e) => setF({ ...f, answer: e.target.value })}
        />
        <div className="flex items-center justify-between gap-4">
          <p className="text-[15px] font-medium">Show on the FAQ page</p>
          <Toggle
            label="Show on the FAQ page"
            checked={f.isPublished}
            onChange={(v) => setF({ ...f, isPublished: v })}
          />
        </div>
      </div>
    </Modal>
  );
}

/** Admin › Content › FAQs: questions on /faqs and in the apps, in the order shown. */
export default function Faqs() {
  useDocumentMeta('FAQs | Admin');
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['admin', 'faqs'], queryFn: () => api('/admin/faqs') });
  const [editing, setEditing] = useState(null);
  const [action, setAction] = useState(null);
  const items = q.data?.items || [];
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['admin', 'faqs'] });
    qc.invalidateQueries({ queryKey: ['faqs'] });
  };
  const reorder = useSubmit(async (ids) => {
    const out = await api('/admin/faqs/order', { method: 'POST', body: { ids } });
    qc.setQueryData(['admin', 'faqs'], out);
    qc.invalidateQueries({ queryKey: ['faqs'] });
  });
  const move = (i, d) => {
    const ids = items.map((x) => x.id);
    [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
    reorder.run(ids);
  };
  const categories = [...new Set(items.map((x) => x.category))];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[15px] text-muted">
          {items.length} questions. Customers see them in this order, grouped by category.
        </p>
        <Button leftIcon={Plus} onClick={() => setEditing('new')}>
          Add a question
        </Button>
      </div>
      {q.isError && <Callout tone="danger">We couldn’t load the FAQs.</Callout>}
      {reorder.error && <Callout tone="danger">{reorder.error.message}</Callout>}
      {!q.data ? (
        <Skeleton className="h-64" />
      ) : (
        <Card padded={false}>
          <ol className="divide-y divide-line" aria-label="FAQs">
            {items.map((f, i) => (
              <li key={f.id} className="flex flex-wrap items-start gap-3 p-4 sm:flex-nowrap">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="info">{f.category}</Badge>
                    {!f.isPublished && <Badge tone="neutral">Hidden</Badge>}
                  </div>
                  <p className="mt-2 font-medium">{f.question}</p>
                  <p className="mt-1 line-clamp-2 text-sm text-muted">{f.answer}</p>
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Move “${f.question}” up`}
                    disabled={i === 0 || reorder.pending}
                    onClick={() => move(i, -1)}
                  >
                    <ArrowUp className="h-4 w-4" aria-hidden />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Move “${f.question}” down`}
                    disabled={i === items.length - 1 || reorder.pending}
                    onClick={() => move(i, 1)}
                  >
                    <ArrowDown className="h-4 w-4" aria-hidden />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Edit “${f.question}”`}
                    onClick={() => setEditing(f)}
                  >
                    <Pencil className="h-4 w-4" aria-hidden />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Delete “${f.question}”`}
                    onClick={() =>
                      setAction({
                        title: 'Delete this question?',
                        body: f.question,
                        cta: 'Delete',
                        tone: 'danger',
                        run: () => api(`/admin/faqs/${f.id}`, { method: 'DELETE' }),
                      })
                    }
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </Button>
                </div>
              </li>
            ))}
          </ol>
        </Card>
      )}
      <FaqForm
        faq={editing}
        categories={categories}
        onClose={() => setEditing(null)}
        onSaved={() => {
          refresh();
          toast.success('Question saved');
        }}
      />
      <ActionModal
        action={action}
        onClose={() => setAction(null)}
        onDone={() => {
          refresh();
          toast.success('Question deleted');
        }}
      />
    </div>
  );
}

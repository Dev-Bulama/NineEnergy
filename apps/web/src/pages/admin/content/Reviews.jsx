import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, EyeOff, MessageSquareReply, Star } from 'lucide-react';
import {
  Badge,
  Button,
  Callout,
  Card,
  EmptyState,
  Modal,
  Skeleton,
  useToast,
} from '../../../components/ui/index.js';
import { Tabs, TextArea } from '../../../components/admin/kit.jsx';
import { Stars } from '../../../components/reviews/Stars.jsx';
import { api } from '../../../lib/api.js';
import { formatLagos } from '../../../lib/wallet.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';

const TONE = { pending: 'warning', published: 'success', hidden: 'neutral' };

/** Admin › Content › Reviews: check customer reviews before they appear on the website. */
export default function Reviews() {
  useDocumentMeta('Reviews | Admin');
  const qc = useQueryClient();
  const toast = useToast();
  const [status, setStatus] = useState('pending');
  const [page, setPage] = useState(1);
  const [replying, setReplying] = useState(null);
  const q = useQuery({
    queryKey: ['admin', 'reviews', status, page],
    queryFn: () => api(`/admin/reviews?status=${status}&page=${page}`),
    placeholderData: (p) => p,
  });
  const update = useSubmit(async (review, body, message) => {
    await api(`/admin/reviews/${review.id}`, { method: 'PATCH', body });
    await qc.invalidateQueries({ queryKey: ['admin', 'reviews'] });
    qc.invalidateQueries({ queryKey: ['reviews'] });
    toast.success(message);
  });
  const d = q.data;
  const total = d ? (status === 'all' ? null : d.counts[status]) : null;
  const pages = total ? Math.ceil(total / d.pageSize) : 1;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[15px] text-muted">
          Customers can review us after a successful purchase. Nothing appears on the website until
          it’s published here.{' '}
          <Link to="/reviews" target="_blank" className="font-medium text-primary hover:underline">
            View the reviews page
          </Link>
        </p>
        {d?.summary.count > 0 && (
          <p className="flex items-center gap-2 text-[15px]">
            <Stars value={d.summary.average} size="h-4 w-4" />
            <span className="font-semibold">{d.summary.average}</span>
            <span className="text-muted">· {d.summary.count} published</span>
          </p>
        )}
      </div>
      <Tabs
        label="Review status"
        value={status}
        onChange={(v) => {
          setStatus(v);
          setPage(1);
        }}
        tabs={[
          { value: 'pending', label: 'Waiting', count: d?.counts.pending },
          { value: 'published', label: 'Published' },
          { value: 'hidden', label: 'Hidden' },
          { value: 'all', label: 'All' },
        ]}
      />
      {update.error && <Callout tone="danger">{update.error.message}</Callout>}
      {q.isPending && <Skeleton className="h-64" />}
      {q.isError && <Callout tone="danger">{q.error.message}</Callout>}
      {d && d.items.length === 0 && (
        <EmptyState
          title={status === 'pending' ? 'Nothing waiting' : 'No reviews here'}
          description="New reviews show up in Waiting."
        />
      )}
      <ul className="space-y-4">
        {d?.items.map((r) => (
          <li key={r.id}>
            <Card as="article" aria-label={`Review by ${r.customer.name}`} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Stars value={r.rating} size="h-5 w-5" />
                  <Badge tone={TONE[r.status]}>{r.status}</Badge>
                  {r.featured && <Badge tone="info">Featured</Badge>}
                </div>
                <p className="text-sm text-muted">{formatLagos(r.updatedAt)}</p>
              </div>
              {r.title && <h2 className="font-heading text-lg font-semibold">{r.title}</h2>}
              <p className="whitespace-pre-line">{r.body}</p>
              <p className="text-sm text-muted">
                <Link
                  to={`/admin/users/${r.customer.id}`}
                  className="font-medium text-primary hover:underline"
                >
                  {r.customer.name}
                </Link>{' '}
                · <span className="font-mono">{r.customer.customerId}</span> · shown as “{r.name}”
                {r.moderatedBy && ` · last checked by ${r.moderatedBy}`}
              </p>
              {r.reply && (
                <div className="rounded-input border-l-4 border-primary bg-surface-2 p-3 text-sm">
                  <p className="font-semibold">Our reply</p>
                  <p className="mt-1">{r.reply}</p>
                </div>
              )}
              <div className="flex flex-wrap gap-2 pt-1">
                {r.status !== 'published' && (
                  <Button
                    size="sm"
                    leftIcon={Eye}
                    onClick={() => update.run(r, { status: 'published' }, 'Review published')}
                  >
                    Publish
                  </Button>
                )}
                {r.status !== 'hidden' && (
                  <Button
                    size="sm"
                    variant="secondary"
                    leftIcon={EyeOff}
                    onClick={() => update.run(r, { status: 'hidden' }, 'Review hidden')}
                  >
                    Hide
                  </Button>
                )}
                {r.status === 'published' && (
                  <Button
                    size="sm"
                    variant="secondary"
                    leftIcon={Star}
                    aria-pressed={r.featured}
                    onClick={() =>
                      update.run(
                        r,
                        { featured: !r.featured },
                        r.featured ? 'Removed from the home page' : 'Featured on the home page',
                      )
                    }
                  >
                    {r.featured ? 'Unfeature' : 'Feature on home page'}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={MessageSquareReply}
                  onClick={() => setReplying(r)}
                >
                  {r.reply ? 'Edit reply' : 'Reply'}
                </Button>
              </div>
            </Card>
          </li>
        ))}
      </ul>
      {pages > 1 && (
        <nav aria-label="Review pages" className="flex items-center justify-between gap-3">
          <Button
            variant="secondary"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            Previous
          </Button>
          <span className="text-sm text-muted">
            Page {page} of {pages}
          </span>
          <Button
            variant="secondary"
            size="sm"
            disabled={page >= pages}
            onClick={() => setPage(page + 1)}
          >
            Next
          </Button>
        </nav>
      )}
      {replying && <ReplyModal review={replying} onClose={() => setReplying(null)} />}
    </div>
  );
}

function ReplyModal({ review, onClose }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [text, setText] = useState(review.reply || '');
  const save = useSubmit(async () => {
    await api(`/admin/reviews/${review.id}`, {
      method: 'PATCH',
      body: { reply: text.trim() || null },
    });
    await qc.invalidateQueries({ queryKey: ['admin', 'reviews'] });
    qc.invalidateQueries({ queryKey: ['reviews'] });
    toast.success(text.trim() ? 'Reply saved' : 'Reply removed');
    onClose();
  });
  return (
    <Modal
      open
      onClose={() => !save.pending && onClose()}
      title={`Reply to ${review.name}`}
      description="Shown under the review on the website, signed “The Nine Energy”."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.pending}>
            Cancel
          </Button>
          <Button loading={save.pending} onClick={() => save.run()}>
            Save reply
          </Button>
        </>
      }
    >
      {save.error && (
        <Callout tone="danger" className="mb-4">
          {save.error.message}
        </Callout>
      )}
      <TextArea
        label="Reply"
        rows={4}
        maxLength={1000}
        value={text}
        onChange={(e) => setText(e.target.value)}
        hint="Leave empty to remove the reply."
      />
    </Modal>
  );
}

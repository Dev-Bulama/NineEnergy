import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Callout, Card, Input, Skeleton, useToast } from '../../components/ui/index.js';
import { TextArea } from '../../components/admin/kit.jsx';
import { StarPicker } from '../../components/reviews/Stars.jsx';
import { useMyReview } from '../../lib/reviews.js';
import { api } from '../../lib/api.js';
import { useSubmit } from '../../lib/useSubmit.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';

const STATUS = {
  pending: ['info', 'Thanks! We’re checking your review. It will appear on our website soon.'],
  published: ['success', 'Your review is live on our website. Thank you!'],
  hidden: ['warning', 'Your review isn’t shown on our website. You can edit it and send it again.'],
};

/** /app/review: the customer's one review of The Nine Energy (after a successful purchase). */
export default function Review() {
  useDocumentMeta('Write a review | The Nine Energy');
  const qc = useQueryClient();
  const toast = useToast();
  const q = useMyReview();
  const [form, setForm] = useState({ rating: 0, title: '', body: '' });
  const existing = q.data?.review;
  useEffect(() => {
    if (existing) setForm({ rating: existing.rating, title: existing.title, body: existing.body });
  }, [existing]);

  const save = useSubmit(async (e) => {
    e?.preventDefault();
    if (!form.rating) {
      const err = new Error('Pick a rating.');
      err.fields = { rating: 'Pick a rating' };
      throw err;
    }
    await api('/me/review', { method: 'PUT', body: form });
    await qc.invalidateQueries({ queryKey: ['me', 'review'] });
    toast.success(existing ? 'Review updated' : 'Thanks for your review!');
  });
  const remove = useSubmit(async () => {
    await api('/me/review', { method: 'DELETE' });
    setForm({ rating: 0, title: '', body: '' });
    await qc.invalidateQueries({ queryKey: ['me', 'review'] });
    toast.success('Review deleted');
  });

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="font-heading text-3xl font-bold">
          {existing ? 'Your review' : 'Write a review'}
        </h1>
        <p className="mt-1 text-[15px] text-muted">
          Tell other customers how The Nine Energy worked for you. Your first name and last initial
          are shown with it.{' '}
          <Link to="/reviews" className="font-medium text-primary hover:underline">
            See all reviews
          </Link>
        </p>
      </div>
      {q.isPending && <Skeleton className="h-80" />}
      {q.isError && <Callout tone="danger">{q.error.message}</Callout>}
      {q.data && !q.data.canReview && (
        <Callout tone="info" title="Buy something first">
          You can leave a review after your first successful purchase.{' '}
          <Link to="/app/services" className="font-semibold text-primary underline">
            Buy utilities
          </Link>
        </Callout>
      )}
      {q.data?.canReview && (
        <Card>
          {existing && (
            <Callout tone={STATUS[existing.status][0]} className="mb-5">
              {STATUS[existing.status][1]}
            </Callout>
          )}
          {existing?.reply && (
            <div className="mb-5 rounded-input border-l-4 border-primary bg-surface-2 p-3 text-sm">
              <p className="font-semibold">Reply from The Nine Energy</p>
              <p className="mt-1">{existing.reply}</p>
            </div>
          )}
          <form onSubmit={save.run} noValidate className="space-y-5">
            {save.error && !Object.keys(save.fields).length && (
              <Callout tone="danger">{save.error.message}</Callout>
            )}
            <StarPicker
              value={form.rating}
              onChange={(rating) => {
                setForm((f) => ({ ...f, rating }));
                save.clearField('rating');
              }}
              error={save.fields.rating}
            />
            <Input
              label="Title (optional)"
              value={form.title}
              maxLength={120}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              error={save.fields.title}
            />
            <TextArea
              label="Your review"
              rows={5}
              maxLength={1000}
              value={form.body}
              onChange={(e) => {
                setForm((f) => ({ ...f, body: e.target.value }));
                save.clearField('body');
              }}
              error={save.fields.body}
              hint={`${form.body.length}/1000. Please don’t include phone numbers, meter numbers or other private details.`}
              required
            />
            <div className="flex flex-wrap gap-3">
              <Button type="submit" loading={save.pending}>
                {existing ? 'Update review' : 'Submit review'}
              </Button>
              {existing && (
                <Button
                  type="button"
                  variant="secondary"
                  loading={remove.pending}
                  onClick={() => remove.run()}
                >
                  Delete review
                </Button>
              )}
            </div>
            {existing && (
              <p className="text-sm text-muted">Edits are checked again before they appear.</p>
            )}
          </form>
        </Card>
      )}
    </div>
  );
}

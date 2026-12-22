import { Quote } from 'lucide-react';
import { Stars } from './Stars.jsx';
import { formatReviewDate } from '../../lib/reviews.js';

export default function ReviewCard({ review }) {
  return (
    <article className="flex h-full flex-col rounded-card border border-line bg-surface-1 p-6">
      <div className="flex items-start justify-between gap-3">
        <Stars value={review.rating} />
        <Quote className="h-7 w-7 shrink-0 text-primary/60" aria-hidden />
      </div>
      {review.title && <h3 className="mt-3 font-heading text-lg font-semibold">{review.title}</h3>}
      <p className="mt-2 flex-1 whitespace-pre-line text-white/90">{review.body}</p>
      <p className="mt-4 font-heading font-semibold">{review.name}</p>
      <p className="text-sm text-muted">{formatReviewDate(review.date)}</p>
      {review.reply && (
        <div className="mt-4 rounded-input border-l-4 border-primary bg-surface-2 p-3 text-sm">
          <p className="font-semibold">Reply from The Nine Energy</p>
          <p className="mt-1 text-white/85">{review.reply}</p>
        </div>
      )}
    </article>
  );
}

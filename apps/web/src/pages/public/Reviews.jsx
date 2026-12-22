import { useState } from 'react';
import { Link } from 'react-router-dom';
import PageHeader from '../../components/public/PageHeader.jsx';
import ErrorState from '../../components/public/ErrorState.jsx';
import { Button, EmptyState, Skeleton } from '../../components/ui/index.js';
import { Stars } from '../../components/reviews/Stars.jsx';
import ReviewCard from '../../components/reviews/ReviewCard.jsx';
import { usePublicReviews } from '../../lib/reviews.js';
import { useAuth } from '../../lib/auth.jsx';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';

/** /reviews: every published customer review, newest first (featured on top). */
export default function Reviews() {
  useDocumentMeta(
    'Customer reviews | The Nine Energy',
    'What customers say about paying for electricity, data, airtime and TV with The Nine Energy.',
  );
  const [page, setPage] = useState(1);
  const { user } = useAuth();
  const { data, isPending, isError, refetch } = usePublicReviews({ page });
  const pages = data ? Math.max(1, Math.ceil(data.count / data.pageSize)) : 1;

  return (
    <>
      <PageHeader
        eyebrow="Reviews"
        title="What our customers say"
        subtitle="Real reviews from customers who have bought with us. We check each one before it appears."
      />
      <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        {isError && <ErrorState onRetry={refetch} />}
        {isPending && (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-56" />
            ))}
          </div>
        )}
        {data && (
          <>
            <div className="mb-8 flex flex-wrap items-center justify-between gap-4 rounded-card border border-line bg-surface-1 p-5">
              {data.count ? (
                <div className="flex flex-wrap items-center gap-4">
                  <p className="font-heading text-5xl font-extrabold">{data.average}</p>
                  <div>
                    <Stars value={data.average} size="h-6 w-6" />
                    <p className="mt-1 text-[15px] text-muted">
                      {data.count.toLocaleString('en-NG')} review{data.count === 1 ? '' : 's'}
                    </p>
                  </div>
                </div>
              ) : (
                <p className="text-[15px] text-muted">No reviews yet.</p>
              )}
              <Button as={Link} to={user ? '/app/review' : '/login?next=%2Fapp%2Freview'}>
                Write a review
              </Button>
            </div>
            {data.items.length === 0 ? (
              <EmptyState
                title="Be the first to review us"
                description="Customers can leave a review after their first purchase."
              />
            ) : (
              <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {data.items.map((r) => (
                  <li key={r.id}>
                    <ReviewCard review={r} />
                  </li>
                ))}
              </ul>
            )}
            {pages > 1 && (
              <nav
                aria-label="Review pages"
                className="mt-8 flex items-center justify-center gap-3"
              >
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
          </>
        )}
      </section>
    </>
  );
}

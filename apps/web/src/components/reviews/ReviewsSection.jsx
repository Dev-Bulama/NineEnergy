import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { Stars } from './Stars.jsx';
import ReviewCard from './ReviewCard.jsx';
import { usePublicReviews } from '../../lib/reviews.js';

/** Landing page: average rating and the featured/latest published reviews. Hidden until there are some. */
export default function ReviewsSection() {
  const { data } = usePublicReviews({ featured: true });
  if (!data?.items?.length) return null;
  return (
    <section
      aria-labelledby="reviews-title"
      className="mx-auto mt-16 max-w-[1440px] px-4 sm:px-6 lg:px-12 xl:px-20"
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id="reviews-title" className="font-heading text-3xl font-bold">
            What our customers say
          </h2>
          <p className="mt-2 flex flex-wrap items-center gap-2 text-[15px] text-muted">
            <Stars value={data.average} />
            <span>
              <span className="font-semibold text-white">{data.average}</span> out of 5 from{' '}
              {data.count.toLocaleString('en-NG')} review{data.count === 1 ? '' : 's'}
            </span>
          </p>
        </div>
        <Link
          to="/reviews"
          className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline"
        >
          Read all reviews <ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
      </div>
      <ul className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {data.items.map((r) => (
          <li key={r.id}>
            <ReviewCard review={r} />
          </li>
        ))}
      </ul>
    </section>
  );
}

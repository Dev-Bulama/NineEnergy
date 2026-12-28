import { useSearchParams } from 'react-router-dom';
import { Newspaper } from 'lucide-react';
import PageHeader from '../../components/public/PageHeader.jsx';
import PostCard from '../../components/public/PostCard.jsx';
import ErrorState from '../../components/public/ErrorState.jsx';
import { Button, EmptyState, Skeleton } from '../../components/ui/index.js';
import { useBlog } from '../../lib/queries.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';
import { cn } from '../../lib/cn.js';

/** /blog: the latest posts, newest first, with a category filter and pages. */
export default function Blog() {
  useDocumentMeta(
    'Blog | The Nine Energy',
    'News, tips and updates from The Nine Energy: saving on electricity, data and airtime, new features and offers.',
  );
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page')) || 1);
  const category = params.get('category') || '';
  const { data, isPending, isError, refetch } = useBlog(page, category);
  const go = (next) => {
    const p = new URLSearchParams();
    if (next.category) p.set('category', next.category);
    if (next.page > 1) p.set('page', String(next.page));
    setParams(p);
    window.scrollTo({ top: 0 });
  };
  const categories = data?.categories || [];

  return (
    <>
      <PageHeader
        eyebrow="Blog"
        title="What’s new at The Nine Energy"
        subtitle="News, tips and updates: new features, offers and ways to save on power, data and airtime."
      />
      <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        {categories.length > 0 && (
          <div className="mb-8 flex flex-wrap gap-2" role="group" aria-label="Categories">
            {['', ...categories].map((c) => (
              <button
                key={c || 'all'}
                type="button"
                aria-pressed={category === c}
                onClick={() => go({ category: c, page: 1 })}
                className={cn(
                  'min-h-11 rounded-full border px-4 text-sm font-medium transition',
                  category === c
                    ? 'border-primary bg-primary/15 text-white'
                    : 'border-line text-muted hover:border-primary/60 hover:text-white',
                )}
              >
                {c || 'All posts'}
              </button>
            ))}
          </div>
        )}
        {isError ? (
          <ErrorState onRetry={refetch} />
        ) : isPending ? (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-80" rounded="rounded-card" />
            ))}
          </div>
        ) : data.items.length === 0 ? (
          <EmptyState
            icon={Newspaper}
            title="No posts yet"
            description="News and tips will appear here soon. Please check back."
          />
        ) : (
          <>
            <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3" aria-label="Posts">
              {data.items.map((post) => (
                <li key={post.slug}>
                  <PostCard post={post} />
                </li>
              ))}
            </ul>
            {data.pages > 1 && (
              <nav
                aria-label="Pages"
                className="mt-10 flex flex-wrap items-center justify-center gap-3"
              >
                <Button
                  variant="secondary"
                  disabled={page <= 1}
                  onClick={() => go({ category, page: page - 1 })}
                >
                  Newer posts
                </Button>
                <span className="text-sm text-muted">
                  Page {page} of {data.pages}
                </span>
                <Button
                  variant="secondary"
                  disabled={page >= data.pages}
                  onClick={() => go({ category, page: page + 1 })}
                >
                  Older posts
                </Button>
              </nav>
            )}
          </>
        )}
      </section>
    </>
  );
}

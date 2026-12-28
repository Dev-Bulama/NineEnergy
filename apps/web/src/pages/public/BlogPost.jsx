import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import PageHeader from '../../components/public/PageHeader.jsx';
import PostBody from '../../components/public/PostBody.jsx';
import PostCard from '../../components/public/PostCard.jsx';
import ErrorState from '../../components/public/ErrorState.jsx';
import { ShareLinks } from '../../components/app/ShareLinks.jsx';
import { Button, EmptyState, Skeleton, useToast } from '../../components/ui/index.js';
import { useBlogPost } from '../../lib/queries.js';
import { postDate, readingMinutes } from '../../lib/blog.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';

/** /blog/:slug: one post, then a few more to read. */
export default function BlogPost() {
  const { slug } = useParams();
  const toast = useToast();
  const { data: post, isPending, isError, error, refetch } = useBlogPost(slug);
  useDocumentMeta(post && `${post.title} | The Nine Energy blog`, post?.excerpt);

  if (isPending)
    return (
      <div className="mx-auto max-w-3xl px-4 py-16" aria-busy="true">
        <Skeleton className="h-12 w-2/3" />
        <Skeleton className="mt-8 h-64 w-full" rounded="rounded-card" />
        <Skeleton className="mt-8 h-5 w-full" />
        <Skeleton className="mt-3 h-5 w-5/6" />
      </div>
    );
  if (isError && error?.status === 404)
    return (
      <section className="mx-auto max-w-3xl px-4 py-16">
        <EmptyState
          title="This post isn’t available"
          description="It may have been moved or taken down. See our latest posts."
          action={
            <Button as={Link} to="/blog">
              Go to the blog
            </Button>
          }
        />
      </section>
    );
  if (isError) return <ErrorState onRetry={refetch} />;

  const url = typeof window !== 'undefined' ? window.location.href.split('?')[0] : '';
  const copy = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Link copied');
    } catch {
      toast.error('Couldn’t copy. Copy the address from your browser instead.');
    }
  };

  return (
    <>
      <PageHeader eyebrow={post.category || 'Blog'} title={post.title} subtitle={post.excerpt}>
        <p className="mt-5 flex flex-wrap gap-x-3 gap-y-1 text-sm text-white/85">
          <time dateTime={post.publishedAt}>{postDate(post.publishedAt)}</time>
          <span aria-hidden>·</span>
          <span>{post.author}</span>
          <span aria-hidden>·</span>
          <span>{readingMinutes(post.body)} min read</span>
        </p>
      </PageHeader>
      <article className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
        {post.cover && (
          <picture>
            <source media="(max-width: 640px)" srcSet={post.cover.mobile} type="image/webp" />
            <source srcSet={post.cover.web} type="image/webp" />
            <img
              src={post.cover.fallback}
              alt={post.cover.alt}
              className="mb-10 w-full rounded-card border border-line"
            />
          </picture>
        )}
        <PostBody body={post.body} />
        <div className="mt-12 border-t border-line pt-6">
          <ShareLinks text={post.title} url={url} subject={post.title} onCopy={(t) => copy(t)} />
        </div>
        <p className="mt-8">
          <Link
            to="/blog"
            className="inline-flex items-center gap-1.5 font-medium text-primary underline-offset-4 hover:underline"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden /> All posts
          </Link>
        </p>
      </article>
      {post.more?.length > 0 && (
        <section className="border-t border-line" aria-labelledby="more-h">
          <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
            <h2 id="more-h" className="font-heading text-2xl font-bold">
              More from the blog
            </h2>
            <ul className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {post.more.map((p) => (
                <li key={p.slug}>
                  <PostCard post={p} headingLevel="h3" />
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}
    </>
  );
}

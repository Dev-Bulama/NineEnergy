import { Link } from 'react-router-dom';
import { Newspaper } from 'lucide-react';
import { Badge } from '../ui/index.js';
import { postDate } from '../../lib/blog.js';

/** A post in a list: picture, category, date, title and a line or two. */
export default function PostCard({ post, headingLevel = 'h2' }) {
  const H = headingLevel;
  return (
    <Link
      to={`/blog/${post.slug}`}
      className="group flex h-full flex-col overflow-hidden rounded-card border border-line bg-surface-1 shadow-card transition hover:border-primary/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
    >
      <div className="aspect-[16/9] w-full overflow-hidden bg-surface-2">
        {post.cover ? (
          <picture>
            <source srcSet={post.cover.mobile} type="image/webp" />
            <img
              src={post.cover.mobileFallback}
              alt=""
              loading="lazy"
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
            />
          </picture>
        ) : (
          <div className="flex h-full items-center justify-center">
            <Newspaper className="h-10 w-10 text-primary/70" aria-hidden />
          </div>
        )}
      </div>
      <div className="flex flex-1 flex-col p-5">
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
          {post.category && <Badge tone="info">{post.category}</Badge>}
          <time dateTime={post.publishedAt}>{postDate(post.publishedAt)}</time>
        </div>
        <H className="mt-3 font-heading text-lg font-semibold leading-snug [overflow-wrap:anywhere] group-hover:text-primary">
          {post.title}
        </H>
        <p className="mt-2 line-clamp-3 text-[15px] text-muted">{post.excerpt}</p>
      </div>
    </Link>
  );
}

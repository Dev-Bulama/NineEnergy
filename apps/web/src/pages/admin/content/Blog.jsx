import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, Newspaper, Pencil, Plus } from 'lucide-react';
import {
  Badge,
  Button,
  Callout,
  Card,
  EmptyState,
  Input,
  Skeleton,
} from '../../../components/ui/index.js';
import { AdminPage, useDebounced } from '../../../components/admin/kit.jsx';
import { api } from '../../../lib/api.js';
import { postDate } from '../../../lib/blog.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';

export const POST_STATE = {
  draft: ['Draft', 'neutral'],
  scheduled: ['Scheduled', 'warning'],
  live: ['Published', 'success'],
};

/** Admin › Blog: every post, drafts first, then newest. */
export default function AdminBlog() {
  useDocumentMeta('Blog | Admin');
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const list = useQuery({
    queryKey: ['admin', 'blog', q],
    queryFn: ({ signal }) =>
      api(`/admin/blog${q ? `?q=${encodeURIComponent(q)}` : ''}`, { signal }),
  });
  const items = list.data?.items || [];

  return (
    <AdminPage
      title="Blog"
      description="Posts on the website’s blog. The newest also show in the app under What’s new."
      actions={
        <>
          <Button
            as="a"
            href="/blog"
            target="_blank"
            rel="noopener noreferrer"
            variant="secondary"
            leftIcon={ExternalLink}
          >
            View blog
          </Button>
          <Button as={Link} to="/admin/blog/new" leftIcon={Plus}>
            New post
          </Button>
        </>
      }
    >
      <Input
        label="Search posts"
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Title or category"
        className="max-w-md"
      />
      {list.isError && <Callout tone="danger">We couldn’t load the posts.</Callout>}
      {!list.data ? (
        <Skeleton className="h-48" />
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            icon={Newspaper}
            title={q ? 'No posts match' : 'No posts yet'}
            description={
              q ? 'Try another word.' : 'Write your first post: news, tips or a new feature.'
            }
            action={
              !q && (
                <Button as={Link} to="/admin/blog/new" leftIcon={Plus}>
                  New post
                </Button>
              )
            }
          />
        </Card>
      ) : (
        <Card padded={false}>
          <ul className="divide-y divide-line" aria-label="Posts">
            {items.map((p) => {
              const [label, tone] = POST_STATE[p.state] || [p.state, 'neutral'];
              return (
                <li key={p.id} className="flex flex-wrap items-center gap-4 p-4">
                  <div className="h-16 w-24 shrink-0 overflow-hidden rounded-input bg-surface-2">
                    {p.cover ? (
                      <img src={p.cover.mobile} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full items-center justify-center">
                        <Newspaper className="h-6 w-6 text-primary/70" aria-hidden />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1 basis-48">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={tone}>{label}</Badge>
                      {p.category && <Badge tone="info">{p.category}</Badge>}
                    </div>
                    <p className="mt-1.5 font-medium [overflow-wrap:anywhere]">{p.title}</p>
                    <p className="mt-0.5 text-sm text-muted">
                      {p.state === 'draft'
                        ? `Not published${p.createdBy ? ` · by ${p.createdBy}` : ''}`
                        : `${p.state === 'scheduled' ? 'Goes live' : 'Published'} ${postDate(p.publishedAt)}`}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {p.state === 'live' && (
                      <Button
                        as="a"
                        href={`/blog/${p.slug}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        size="sm"
                        variant="secondary"
                        aria-label={`View ${p.title}`}
                        leftIcon={ExternalLink}
                      >
                        View
                      </Button>
                    )}
                    <Button
                      as={Link}
                      to={`/admin/blog/${p.id}`}
                      size="sm"
                      aria-label={`Edit ${p.title}`}
                      leftIcon={Pencil}
                    >
                      Edit
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </AdminPage>
  );
}

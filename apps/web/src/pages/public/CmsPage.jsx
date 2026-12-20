import PageHeader from '../../components/public/PageHeader.jsx';
import RichBlocks from '../../components/public/RichBlocks.jsx';
import ErrorState from '../../components/public/ErrorState.jsx';
import NotFound from '../NotFound.jsx';
import { Skeleton } from '../../components/ui/index.js';
import { usePage } from '../../lib/queries.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';

/** About / Terms / Privacy / Refund policy — all from cms_pages. */
export default function CmsPage({ slug }) {
  const { data, isPending, isError, error, refetch } = usePage(slug);
  useDocumentMeta(
    data && (data.seoTitle || `${data.title} | The Nine Energy`),
    data?.seoDescription,
  );

  if (isPending)
    return (
      <div className="mx-auto max-w-3xl px-4 py-16" aria-busy="true">
        <Skeleton className="h-12 w-2/3" />
        <Skeleton className="mt-8 h-5 w-full" />
        <Skeleton className="mt-3 h-5 w-5/6" />
      </div>
    );
  if (isError) return error?.status === 404 ? <NotFound /> : <ErrorState onRetry={refetch} />;

  return (
    <>
      <PageHeader title={data.title} />
      <article className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <RichBlocks blocks={data.body} />
        {data.updatedAt && (
          <p className="mt-10 text-sm text-muted">
            Last updated{' '}
            {new Date(data.updatedAt).toLocaleDateString('en-NG', { dateStyle: 'long' })}
          </p>
        )}
      </article>
    </>
  );
}

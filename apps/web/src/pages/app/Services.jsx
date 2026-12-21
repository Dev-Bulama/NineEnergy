import { Link } from 'react-router-dom';
import { Callout, Skeleton, ServiceTile, EmptyState } from '../../components/ui/index.js';
import { useCatalogue, CATEGORY_ICONS } from '../../lib/purchases.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';

/** Everything the customer can buy, grouped by category. Driven by the catalogue. */
export default function Services() {
  useDocumentMeta('Pay bills | The Nine Energy');
  const q = useCatalogue();
  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-heading text-3xl font-bold">Pay bills</h1>
        <p className="mt-1 text-muted">Airtime, data, electricity and TV, paid from your wallet.</p>
      </div>
      {q.isError && (
        <Callout tone="danger">We couldn’t load services. Refresh to try again.</Callout>
      )}
      {q.isPending && (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-40" />
          ))}
        </div>
      )}
      {q.data && q.data.categories.length === 0 && (
        <EmptyState
          title="No services yet"
          description="Services appear here once they’re switched on. Please check back soon."
        />
      )}
      {q.data && q.data.categories.length > 0 && (
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5" aria-label="Services">
          {q.data.categories.map((c) => (
            <li key={c.slug} className="flex">
              <ServiceTile
                as={Link}
                to={`/app/buy/${c.slug}`}
                icon={CATEGORY_ICONS[c.icon] || CATEGORY_ICONS.grid}
                title={c.name}
                className="w-full"
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

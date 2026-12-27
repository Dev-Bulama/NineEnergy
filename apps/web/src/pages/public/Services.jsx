import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import PageHeader from '../../components/public/PageHeader.jsx';
import ErrorState from '../../components/public/ErrorState.jsx';
import { MoreToggle, Skeleton } from '../../components/ui/index.js';
import { iconFor } from '../../components/Icon.jsx';
import { useServicePages } from '../../lib/queries.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';
import { useComingSoon } from '../../lib/comingSoon.js';
import SoonBadge from '../../components/public/SoonBadge.jsx';

export default function Services() {
  const { data, isPending, isError, refetch } = useServicePages();
  useDocumentMeta('Our Services | The Nine Energy');
  const soon = useComingSoon();
  return (
    <>
      <PageHeader
        eyebrow="Services"
        title="Everything you pay for, in one wallet"
        subtitle="Electricity, connectivity, entertainment, education, insurance, cooking gas and fuel."
      />
      <section className="mx-auto max-w-[1440px] px-4 py-12 sm:px-6 lg:px-12 xl:px-20">
        {isError ? (
          <ErrorState onRetry={refetch} />
        ) : (
          <ul
            className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
            aria-busy={isPending || undefined}
          >
            {isPending
              ? Array.from({ length: 8 }, (_, i) => (
                  <li key={i}>
                    <Skeleton className="h-52" rounded="rounded-card" />
                  </li>
                ))
              : data
                  .filter((s) => !soon(s.slug))
                  .map((s) => {
                    const Icon = iconFor(s.icon);
                    return (
                      <li key={s.slug}>
                        <Link
                          to={`/services/${s.slug}`}
                          className="group flex h-full flex-col rounded-card border border-line bg-surface-1 bg-card-sheen p-6 shadow-card transition-colors hover:border-primary/60"
                        >
                          <span className="flex items-start justify-between gap-3">
                            <Icon className="h-10 w-10 text-primary" aria-hidden />
                            {soon(s.slug) && <SoonBadge />}
                          </span>
                          <h2 className="mt-4 font-heading text-xl font-semibold">{s.title}</h2>
                          <p className="mt-2 flex-1 text-sm text-muted">{s.summary}</p>
                          <span className="mt-5 inline-flex items-center gap-1.5 font-semibold text-primary">
                            Learn more{' '}
                            <ArrowRight
                              className="h-4 w-4 transition-transform group-hover:translate-x-1"
                              aria-hidden
                            />
                          </span>
                        </Link>
                      </li>
                    );
                  })}
          </ul>
        )}
        {data?.some((s) => soon(s.slug)) && (
          <MoreToggle label="More services" className="mt-8">
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Coming soon">
              {data
                .filter((s) => soon(s.slug))
                .map((s) => {
                  const Icon = iconFor(s.icon);
                  return (
                    <li key={s.slug}>
                      <Link
                        to={`/services/${s.slug}`}
                        className="flex h-full flex-col rounded-card border border-line bg-surface-1 p-6 shadow-card transition-colors hover:border-primary/60"
                      >
                        <span className="flex items-start justify-between gap-3">
                          <Icon className="h-10 w-10 text-primary" aria-hidden />
                          <SoonBadge />
                        </span>
                        <h2 className="mt-4 font-heading text-xl font-semibold">{s.title}</h2>
                        <p className="mt-2 flex-1 text-sm text-muted">{s.summary}</p>
                      </Link>
                    </li>
                  );
                })}
            </ul>
          </MoreToggle>
        )}
      </section>
    </>
  );
}

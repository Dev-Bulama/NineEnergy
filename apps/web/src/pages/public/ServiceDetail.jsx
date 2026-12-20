import { Link, useParams } from 'react-router-dom';
import { CheckCircle2, ArrowRight, ArrowLeft } from 'lucide-react';
import PageHeader from '../../components/public/PageHeader.jsx';
import ErrorState from '../../components/public/ErrorState.jsx';
import NotFound from '../NotFound.jsx';
import { Button, Card, Skeleton } from '../../components/ui/index.js';
import { iconFor } from '../../components/Icon.jsx';
import { useServicePages } from '../../lib/queries.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';

export default function ServiceDetail() {
  const { slug } = useParams();
  const { data, isPending, isError, refetch } = useServicePages();
  const svc = data?.find((s) => s.slug === slug);
  useDocumentMeta(svc && `${svc.title} | The Nine Energy`, svc?.summary);

  if (isPending)
    return (
      <div className="mx-auto max-w-[1440px] px-4 py-16 lg:px-20" aria-busy="true">
        <Skeleton className="h-12 w-1/2" />
        <Skeleton className="mt-6 h-6 w-2/3" />
      </div>
    );
  if (isError) return <ErrorState onRetry={refetch} />;
  if (!svc) return <NotFound />;

  const Icon = iconFor(svc.icon);
  return (
    <>
      <PageHeader eyebrow={svc.title} title={svc.headline} subtitle={svc.summary}>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button as={Link} to="/signup" size="lg" rightIcon={ArrowRight}>
            Get Started Now
          </Button>
          <Button as={Link} to="/services" size="lg" variant="secondary" leftIcon={ArrowLeft}>
            All services
          </Button>
        </div>
      </PageHeader>
      <section className="mx-auto grid max-w-[1440px] gap-6 px-4 py-12 sm:px-6 lg:grid-cols-[1fr,360px] lg:px-12 xl:px-20">
        <Card>
          <h2 className="font-heading text-2xl font-semibold">What you get</h2>
          <ul className="mt-6 space-y-4">
            {svc.features.map((f) => (
              <li key={f} className="flex gap-3 text-[17px]">
                <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-primary" aria-hidden />
                {f}
              </li>
            ))}
          </ul>
        </Card>
        <Card className="flex flex-col items-center justify-center gap-4 text-center">
          <span className="grid h-24 w-24 place-items-center rounded-full bg-primary/10">
            <Icon className="h-12 w-12 text-primary" aria-hidden />
          </span>
          <p className="font-heading text-xl font-semibold">Ready in a few taps</p>
          <p className="text-sm text-muted">
            Create an account, fund your wallet and pay in seconds on web or the mobile app.
          </p>
          <Button as={Link} to="/signup" fullWidth>
            Create free account
          </Button>
        </Card>
      </section>
    </>
  );
}

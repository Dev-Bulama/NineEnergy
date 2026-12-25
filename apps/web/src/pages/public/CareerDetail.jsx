import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarClock, ExternalLink, MapPin, Mail, Send } from 'lucide-react';
import ApplicationForm from '../../components/public/ApplicationForm.jsx';
import PageHeader from '../../components/public/PageHeader.jsx';
import ErrorState from '../../components/public/ErrorState.jsx';
import { Badge, Button, Card, EmptyState, Skeleton } from '../../components/ui/index.js';
import { useCareer } from '../../lib/queries.js';
import { applyHref, descriptionBlocks, employmentLabel, formatDay } from '../../lib/careers.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';

function ApplyCard({ job }) {
  const external = Boolean(job.applyUrl);
  if (job.applyOnSite)
    return (
      <Card>
        <p className="font-heading text-lg font-semibold">Interested?</p>
        <p className="mt-1 text-[15px] text-muted">
          Send your details and CV with the form on this page.
        </p>
        <Button as="a" href="#apply" className="mt-4 w-full" leftIcon={Send}>
          Apply for this role
        </Button>
        {job.closesOn && (
          <p className="mt-3 flex items-center gap-1.5 text-sm text-muted">
            <CalendarClock className="h-4 w-4" aria-hidden /> Closes {formatDay(job.closesOn)}
          </p>
        )}
      </Card>
    );
  return (
    <Card>
      <p className="font-heading text-lg font-semibold">Interested?</p>
      <p className="mt-1 text-[15px] text-muted">
        {external
          ? 'Apply on our application form.'
          : 'Email your CV and a short note about why this role fits you.'}
      </p>
      <Button
        as="a"
        href={applyHref(job)}
        className="mt-4 w-full"
        leftIcon={external ? ExternalLink : Mail}
        {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
      >
        Apply for this role
      </Button>
      {!external && (
        <p className="mt-3 text-sm text-muted [overflow-wrap:anywhere]">
          Or write to <span className="font-medium">{job.applyEmail}</span>
        </p>
      )}
      {job.closesOn && (
        <p className="mt-3 flex items-center gap-1.5 text-sm text-muted">
          <CalendarClock className="h-4 w-4" aria-hidden /> Closes {formatDay(job.closesOn)}
        </p>
      )}
    </Card>
  );
}

/** /careers/:slug: one open role. */
export default function CareerDetail() {
  const { slug } = useParams();
  const { data: job, isPending, isError, error, refetch } = useCareer(slug);
  useDocumentMeta(job && `${job.title} | Careers | The Nine Energy`, job?.summary);

  if (isPending)
    return (
      <div className="mx-auto max-w-5xl px-4 py-16" aria-busy="true">
        <Skeleton className="h-12 w-2/3" />
        <Skeleton className="mt-8 h-5 w-full" />
        <Skeleton className="mt-3 h-5 w-5/6" />
      </div>
    );
  if (isError && error?.status === 404)
    return (
      <section className="mx-auto max-w-3xl px-4 py-16">
        <EmptyState
          title="This role isn’t open any more"
          description="It may have been filled or closed. See the roles we’re hiring for now."
          action={
            <Button as={Link} to="/careers">
              See open roles
            </Button>
          }
        />
      </section>
    );
  if (isError) return <ErrorState onRetry={refetch} />;

  return (
    <>
      <PageHeader eyebrow={job.department} title={job.title} subtitle={job.summary}>
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <Badge tone="neutral">{employmentLabel(job.employmentType)}</Badge>
          <span className="inline-flex items-center gap-1.5 text-sm text-white/85">
            <MapPin className="h-4 w-4" aria-hidden /> {job.location}
          </span>
        </div>
      </PageHeader>
      <section className="mx-auto grid max-w-5xl gap-8 px-4 py-12 sm:px-6 lg:grid-cols-[1fr_20rem]">
        <article className="min-w-0 space-y-4 text-[16px] leading-relaxed">
          {descriptionBlocks(job.description).map((b, i) =>
            b.type === 'ul' ? (
              <ul key={i} className="list-disc space-y-1.5 pl-6 marker:text-primary">
                {b.items.map((it, j) => (
                  <li key={j} className="[overflow-wrap:anywhere]">
                    {it}
                  </li>
                ))}
              </ul>
            ) : (
              <p key={i} className="[overflow-wrap:anywhere]">
                {b.text}
              </p>
            ),
          )}
          <p className="pt-4">
            <Link
              to="/careers"
              className="inline-flex items-center gap-1.5 font-medium text-primary underline-offset-4 hover:underline"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden /> All open roles
            </Link>
          </p>
        </article>
        <aside aria-label="How to apply" className="lg:sticky lg:top-24 lg:self-start">
          <ApplyCard job={job} />
        </aside>
      </section>
      {job.applyOnSite && (
        <section className="mx-auto grid max-w-5xl gap-8 px-4 pb-16 sm:px-6 lg:grid-cols-[1fr_20rem]">
          <ApplicationForm job={job} />
        </section>
      )}
    </>
  );
}

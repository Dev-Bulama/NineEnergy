import { Link } from 'react-router-dom';
import { ArrowRight, Briefcase, CalendarClock, MapPin, Mail } from 'lucide-react';
import PageHeader from '../../components/public/PageHeader.jsx';
import ErrorState from '../../components/public/ErrorState.jsx';
import { Badge, Card, EmptyState, Skeleton } from '../../components/ui/index.js';
import { useBootstrap, useCareers } from '../../lib/queries.js';
import { employmentLabel, formatDay } from '../../lib/careers.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';

const VALUES = [
  ['Customers first', 'Every bill we help pay keeps a light on or a family connected.'],
  ['Own the outcome', 'Small teams, real responsibility, and the room to fix what you find.'],
  ['Keep it simple', 'Clear products, clear writing, clear decisions.'],
];

/** /careers: why join, then the open roles (managed in Admin › Content › Careers). */
export default function Careers() {
  useDocumentMeta(
    'Careers | The Nine Energy',
    'Join The Nine Energy and help millions of Nigerians pay for power, data and fuel with ease.',
  );
  const { data, isPending, isError, refetch } = useCareers();
  const { data: boot } = useBootstrap();
  const email = boot?.site?.contact?.email;
  const jobs = data?.items || [];

  return (
    <>
      <PageHeader
        eyebrow="Careers"
        title="Build the way Nigeria pays for energy"
        subtitle="We’re a small team making power, data and fuel simple to pay for. Come help."
      />
      <section className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <ul className="grid gap-4 sm:grid-cols-3" aria-label="How we work">
          {VALUES.map(([title, text]) => (
            <li key={title}>
              <Card className="h-full">
                <p className="font-heading text-lg font-semibold">{title}</p>
                <p className="mt-2 text-[15px] text-muted">{text}</p>
              </Card>
            </li>
          ))}
        </ul>

        <h2 className="mt-14 font-heading text-2xl font-bold md:text-3xl">Open roles</h2>
        <div className="mt-6">
          {isError ? (
            <ErrorState onRetry={refetch} />
          ) : isPending ? (
            <div className="space-y-3" aria-busy="true">
              {Array.from({ length: 3 }, (_, i) => (
                <Skeleton key={i} className="h-28" rounded="rounded-card" />
              ))}
            </div>
          ) : jobs.length === 0 ? (
            <EmptyState
              icon={Briefcase}
              title="No open roles right now"
              description={
                email
                  ? `We’re always glad to meet good people. Send your CV to ${email} and we’ll keep it on file.`
                  : 'Check back soon: new roles are posted here first.'
              }
            />
          ) : (
            <ul className="space-y-3" aria-label="Open roles">
              {jobs.map((job) => (
                <li key={job.slug}>
                  <Card
                    as={Link}
                    to={`/careers/${job.slug}`}
                    interactive
                    className="group flex flex-col gap-3 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="info">{job.department}</Badge>
                        <Badge tone="neutral">{employmentLabel(job.employmentType)}</Badge>
                      </div>
                      <h3 className="mt-2 font-heading text-lg font-semibold [overflow-wrap:anywhere]">
                        {job.title}
                      </h3>
                      <p className="mt-1 text-[15px] text-muted">{job.summary}</p>
                      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
                        <span className="inline-flex items-center gap-1.5">
                          <MapPin className="h-4 w-4" aria-hidden /> {job.location}
                        </span>
                        {job.closesOn && (
                          <span className="inline-flex items-center gap-1.5">
                            <CalendarClock className="h-4 w-4" aria-hidden /> Apply by{' '}
                            {formatDay(job.closesOn)}
                          </span>
                        )}
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 font-medium text-primary">
                      View role
                      <ArrowRight
                        className="h-4 w-4 transition-transform group-hover:translate-x-0.5"
                        aria-hidden
                      />
                    </span>
                  </Card>
                </li>
              ))}
            </ul>
          )}
        </div>

        {jobs.length > 0 && email && (
          <p className="mt-10 flex items-start gap-2 text-[15px] text-muted">
            <Mail className="mt-0.5 h-4 w-4" aria-hidden />
            <span>
              Don’t see your role? Send your CV to{' '}
              <a
                className="font-medium text-primary underline-offset-4 hover:underline"
                href={`mailto:${email}`}
              >
                {email}
              </a>
              .
            </span>
          </p>
        )}
      </section>
    </>
  );
}

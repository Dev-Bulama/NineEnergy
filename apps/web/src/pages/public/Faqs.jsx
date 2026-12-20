import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, ChevronDown } from 'lucide-react';
import PageHeader from '../../components/public/PageHeader.jsx';
import ErrorState from '../../components/public/ErrorState.jsx';
import { Button, EmptyState, Input, Skeleton } from '../../components/ui/index.js';
import { cn } from '../../lib/cn.js';
import { useFaqs } from '../../lib/queries.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';

export default function Faqs() {
  const { data = [], isPending, isError, refetch } = useFaqs();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('All');
  useDocumentMeta('FAQs | The Nine Energy');

  const categories = useMemo(() => ['All', ...new Set(data.map((f) => f.category))], [data]);
  const shown = data.filter(
    (f) =>
      (cat === 'All' || f.category === cat) &&
      (!q || `${f.question} ${f.answer}`.toLowerCase().includes(q.toLowerCase())),
  );

  return (
    <>
      <PageHeader
        eyebrow="Help centre"
        title="Frequently asked questions"
        subtitle="Quick answers about wallets, payments, tokens, deliveries and security."
      />
      <section className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <Input
          label="Search FAQs"
          leftIcon={Search}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onClear={() => setQ('')}
          placeholder="e.g. token, refund, wallet"
        />
        <div role="group" aria-label="Filter by category" className="mt-5 flex flex-wrap gap-2">
          {categories.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={cat === c}
              onClick={() => setCat(c)}
              className={cn(
                'rounded-full border px-4 py-1.5 text-sm font-medium',
                cat === c
                  ? 'border-primary bg-primary text-black'
                  : 'border-line hover:border-line-strong',
              )}
            >
              {c}
            </button>
          ))}
        </div>
        <div className="mt-8">
          {isError ? (
            <ErrorState onRetry={refetch} />
          ) : isPending ? (
            <div className="space-y-3" aria-busy="true">
              {Array.from({ length: 5 }, (_, i) => (
                <Skeleton key={i} className="h-16" rounded="rounded-input" />
              ))}
            </div>
          ) : shown.length === 0 ? (
            <EmptyState
              title="No matching questions"
              description="Try another word, or ask our team directly."
              action={
                <Button as={Link} to="/contact">
                  Contact support
                </Button>
              }
            />
          ) : (
            <ul className="space-y-3">
              {shown.map((f) => (
                <li key={f.id}>
                  <details className="group rounded-input border border-line bg-surface-1 open:border-primary/50">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-5 font-heading text-[17px] font-medium [&::-webkit-details-marker]:hidden">
                      {f.question}
                      <ChevronDown
                        className="h-5 w-5 shrink-0 text-primary transition-transform group-open:rotate-180"
                        aria-hidden
                      />
                    </summary>
                    <p className="px-5 pb-5 text-white/85">{f.answer}</p>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </>
  );
}

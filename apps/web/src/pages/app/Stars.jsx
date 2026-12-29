import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Star } from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import { Badge, Button, Callout, Card, Skeleton, useToast } from '../../components/ui/index.js';
import { api } from '../../lib/api.js';
import { useSubmit } from '../../lib/useSubmit.js';
import { formatLagos } from '../../lib/wallet.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';

/** Star colours: blank (outline) → black → blue → gold, on light discs so black shows. */
export const STAR_STYLE = {
  blank: { label: 'Blank', className: 'text-neutral-400', fill: 'none' },
  black: { label: 'Black', className: 'text-neutral-950', fill: 'currentColor' },
  blue: { label: 'Blue', className: 'text-sky-600', fill: 'currentColor' },
  gold: { label: 'Gold', className: 'text-[#E5A800]', fill: '#FFC300' },
};

/** The five stars. `compact` is the smaller row on the dashboard card. */
export function StarRow({ stars, size = 'h-10 w-10', compact = false }) {
  return (
    <ol className={`flex gap-2 ${compact ? '' : 'flex-wrap'}`} aria-label="Your stars">
      {stars.map((c, i) => (
        <li
          key={i}
          data-testid={compact ? `home-star-${i + 1}-${c}` : undefined}
          className={`flex ${compact ? 'h-9 w-9' : 'h-14 w-14'} items-center justify-center rounded-full bg-white ring-1 ring-line`}
        >
          <Star
            className={`${compact ? 'h-6 w-6' : size} ${STAR_STYLE[c].className}`}
            fill={STAR_STYLE[c].fill}
            strokeWidth={1.5}
            aria-hidden
          />
          <span className="sr-only">
            Star {i + 1}: {STAR_STYLE[c].label}
          </span>
        </li>
      ))}
    </ol>
  );
}

const RESULT = {
  waiting: ['Waiting for the draw', 'info'],
  won: ['You won!', 'success'],
  not_drawn: ['Not picked this time', 'neutral'],
};

/** Gold Stars: every qualifying top-up moves a star one colour; all gold, enter the draw. */
export default function Stars() {
  useDocumentMeta('Gold Stars | The Nine Energy');
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['stars'], queryFn: ({ signal }) => api('/stars', { signal }) });
  const enter = useSubmit(async () => {
    const out = await api('/stars/enter', { method: 'POST' });
    qc.setQueryData(['stars'], out.stars);
    toast.success('You’re in the draw. Your stars start again.');
  });
  if (q.isPending) return <Skeleton className="mx-auto h-96 max-w-3xl" />;
  if (q.isError) return <Callout tone="danger">{q.error.message}</Callout>;
  const d = q.data;
  const left = 15 - d.steps;
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="font-heading text-3xl font-bold">Gold Stars</h1>
        <p className="mt-1 text-muted">
          Every wallet top-up of {formatNaira(d.minFunding)} or more moves one star forward: blank
          to black, black to blue, blue to gold. When all five are gold, post your entry into the
          draw.
        </p>
      </div>
      {!d.enabled ? (
        <Callout tone="info">Gold Stars isn’t running right now.</Callout>
      ) : (
        <>
          <Card className="space-y-4">
            <StarRow stars={d.stars} />
            <p className="text-[15px]" data-testid="stars-progress">
              {left === 0
                ? 'All five stars are gold!'
                : `${d.steps} of 15 steps. ${left} more qualifying top-up${left === 1 ? '' : 's'} to go.`}
            </p>
            {enter.error && <Callout tone="danger">{enter.error.message}</Callout>}
            {d.draw ? (
              <p className="text-sm text-muted">
                Current draw: <span className="font-medium text-white">{d.draw.title}</span> ·
                prize: {d.draw.prize} · entries close {formatLagos(d.draw.closesAt)}
              </p>
            ) : (
              <p className="text-sm text-muted">
                No draw is open right now. Gold stars are kept until the next one.
              </p>
            )}
            <div className="flex flex-wrap gap-3">
              <Button disabled={!d.canEnter} loading={enter.pending} onClick={() => enter.run()}>
                Post my entry
              </Button>
              <Button as={Link} to="/app/wallet" variant="secondary">
                Top up wallet
              </Button>
            </div>
          </Card>
          {(d.termsUrl || d.permitNumber) && (
            <p className="text-sm text-muted">
              {d.termsUrl && (
                <a
                  href={d.termsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary underline underline-offset-4"
                >
                  Terms & conditions
                </a>
              )}
              {d.permitNumber ? ` · Approval ${d.permitNumber}` : ''}
            </p>
          )}
        </>
      )}
      <section aria-labelledby="entries-h" className="space-y-3">
        <h2 id="entries-h" className="font-heading text-xl font-semibold">
          Your entries
        </h2>
        {d.entries.length === 0 ? (
          <p className="text-muted">No entries yet.</p>
        ) : (
          <Card padded={false}>
            <ul className="divide-y divide-line">
              {d.entries.map((e) => {
                const [label, tone] = RESULT[e.result];
                return (
                  <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 p-4">
                    <span>
                      <span className="block font-medium">{e.draw}</span>
                      <span className="block text-sm text-muted">{formatLagos(e.at)}</span>
                    </span>
                    <Badge tone={tone}>{label}</Badge>
                  </li>
                );
              })}
            </ul>
          </Card>
        )}
      </section>
    </div>
  );
}

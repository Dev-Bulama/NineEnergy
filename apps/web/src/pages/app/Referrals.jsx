import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Copy, Check, Share2, Users, Gift, Wallet } from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import {
  Card,
  Button,
  Callout,
  Badge,
  Skeleton,
  StatCard,
  EmptyState,
  useToast,
} from '../../components/ui/index.js';
import { api } from '../../lib/api.js';
import { formatLagos } from '../../lib/wallet.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';

const TRIGGER = {
  first_funding: 'funds their wallet for the first time',
  first_purchase: 'makes their first purchase',
};

/** Referral code, share link and what it has earned. */
export default function Referrals() {
  useDocumentMeta('Refer & earn | The Nine Energy');
  const toast = useToast();
  const [copied, setCopied] = useState(null);
  const q = useQuery({
    queryKey: ['referrals'],
    queryFn: ({ signal }) => api('/referrals', { signal }),
  });
  if (q.isPending) return <Skeleton className="mx-auto h-96 max-w-4xl" />;
  if (q.isError)
    return <Callout tone="danger">We couldn’t load your referrals. Refresh to try again.</Callout>;
  const r = q.data;
  const link = `${window.location.origin}/signup?ref=${encodeURIComponent(r.code)}`;
  const copy = async (what, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      toast.error('Couldn’t copy. Select the text and copy it instead.');
    }
  };
  const share = async () => {
    const text = `Pay for airtime, data, electricity and TV in seconds with The Nine Energy. Sign up with my code ${r.code}:`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'The Nine Energy', text, url: link });
      } catch {
        /* dismissed */
      }
    } else copy('link', `${text} ${link}`);
  };
  const p = r.program;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="font-heading text-3xl font-bold">Refer &amp; earn</h1>
        <p className="mt-1 text-muted">Invite friends and family to The Nine Energy.</p>
      </div>

      <Card className="relative overflow-hidden">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full bg-primary/15 blur-3xl"
        />
        <div className="relative space-y-5">
          {p.enabled ? (
            <p className="max-w-xl text-lg">
              Earn{' '}
              <strong className="font-heading text-primary">{formatNaira(p.referrerBonus)}</strong>{' '}
              when someone you invite {TRIGGER[p.trigger] || 'gets started'}
              {p.trigger === 'first_funding' && p.minAmount
                ? ` with ${formatNaira(p.minAmount)} or more`
                : ''}
              .{p.refereeBonus > 0 && ` They get ${formatNaira(p.refereeBonus)} too.`}
            </p>
          ) : (
            <Callout tone="info">
              Referral rewards are paused right now. You can still share your code.
            </Callout>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <p className="text-sm text-muted">Your code</p>
              <div className="flex items-center gap-2">
                <span
                  className="flex-1 rounded-xl border border-dashed border-primary/60 bg-primary/5 px-4 py-3 text-center font-heading text-2xl font-bold tracking-[0.2em] text-primary"
                  data-testid="referral-code"
                >
                  {r.code}
                </span>
                <Button
                  variant="secondary"
                  size="icon"
                  onClick={() => copy('code', r.code)}
                  aria-label="Copy code"
                >
                  {copied === 'code' ? (
                    <Check className="h-5 w-5 text-success" aria-hidden />
                  ) : (
                    <Copy className="h-5 w-5" aria-hidden />
                  )}
                </Button>
              </div>
            </div>
            <div className="min-w-0 space-y-2">
              <p className="text-sm text-muted">Your link</p>
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate rounded-xl border border-line bg-surface-2 px-4 py-3.5 text-sm">
                  {link}
                </span>
                <Button
                  variant="secondary"
                  size="icon"
                  onClick={() => copy('link', link)}
                  aria-label="Copy link"
                >
                  {copied === 'link' ? (
                    <Check className="h-5 w-5 text-success" aria-hidden />
                  ) : (
                    <Copy className="h-5 w-5" aria-hidden />
                  )}
                </Button>
              </div>
            </div>
          </div>
          <Button leftIcon={Share2} onClick={share}>
            Share invite
          </Button>
          <p aria-live="polite" className="sr-only">
            {copied ? 'Copied' : ''}
          </p>
        </div>
      </Card>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard icon={Users} label="Joined with your code" value={String(r.joined)} />
        <StatCard icon={Gift} label="Rewards earned" value={String(r.rewarded)} />
        <StatCard icon={Wallet} label="Total earned" value={formatNaira(r.earned)} />
      </div>

      <Card>
        <h2 className="mb-4 font-heading text-xl font-semibold">Rewards</h2>
        {r.history.length === 0 ? (
          <EmptyState
            icon={Gift}
            title="No rewards yet"
            description="Rewards appear here as soon as someone you invite qualifies. They go straight to your wallet."
          />
        ) : (
          <ul className="divide-y divide-line">
            {r.history.map((h, i) => (
              <li key={i} className="flex items-center justify-between gap-3 py-3">
                <div>
                  <p className="font-medium">{h.name}</p>
                  <p className="text-sm text-muted">{formatLagos(h.at)}</p>
                </div>
                <div className="flex items-center gap-3">
                  <Badge tone={h.status === 'credited' ? 'success' : 'neutral'}>
                    {h.status === 'credited' ? 'Paid' : h.status}
                  </Badge>
                  <span className="font-heading font-semibold">{formatNaira(h.amount)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

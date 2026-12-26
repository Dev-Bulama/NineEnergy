import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Megaphone,
  Share2,
  ShoppingCart,
  UserCheck,
  Users,
} from 'lucide-react';
import { NIGERIAN_STATES } from '@nine/shared/constants';
import {
  Badge,
  Button,
  Callout,
  Card,
  EmptyState,
  Select,
  Skeleton,
  StatCard,
  useToast,
} from '../../components/ui/index.js';
import { Checkbox } from '../../components/auth/fields.jsx';
import { Pagination } from '../../components/admin/kit.jsx';
import { api } from '../../lib/api.js';
import { useSubmit } from '../../lib/useSubmit.js';
import { formatLagos } from '../../lib/wallet.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';

/**
 * Marketer: customers who have made purchases join here and get a marketer code; everyone
 * who signs up with it is counted as theirs (Admin › Marketers sees who and when).
 */
export default function Marketer() {
  useDocumentMeta('Marketer | The Nine Energy');
  const [page, setPage] = useState(1);
  const q = useQuery({
    queryKey: ['marketer', page],
    queryFn: ({ signal }) => api(`/marketer/me?page=${page}`, { signal }),
    placeholderData: (p) => p,
  });
  if (q.isPending) return <Skeleton className="mx-auto h-96 max-w-4xl" />;
  if (q.isError) return <Callout tone="danger">{q.error.message}</Callout>;
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="font-heading text-3xl font-bold">Marketer</h1>
        <p className="mt-1 text-muted">
          Sign people up to The Nine Energy with your own marketer code.
        </p>
      </div>
      {q.data.isMarketer ? (
        <Dashboard m={q.data} page={page} onPage={setPage} />
      ) : (
        <Join e={q.data} />
      )}
    </div>
  );
}

function Join({ e }) {
  const qc = useQueryClient();
  const [state, setState] = useState('');
  const [agree, setAgree] = useState(false);
  const join = useSubmit(async () => {
    const out = await api('/marketer/join', {
      method: 'POST',
      body: { state, acceptTerms: agree },
    });
    qc.setQueryData(['marketer', 1], out);
    qc.invalidateQueries({ queryKey: ['me'] }); // the notification says “You’re now a marketer”
  });
  if (!e.enabled)
    return <Callout tone="info">The marketer programme isn’t open right now.</Callout>;
  const left = Math.max(0, e.minPurchases - e.purchases);
  return (
    <div className="grid gap-5 md:grid-cols-2">
      <Card>
        <h2 className="font-heading text-xl font-semibold">How it works</h2>
        <ul className="mt-4 space-y-3 text-[15px]">
          {[
            'Join below and get your marketer code',
            'Share it with people who don’t use The Nine Energy yet',
            'They enter it when they create their account',
            'See everyone you signed up, and who has started buying',
          ].map((t) => (
            <li key={t} className="flex gap-3">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
              {t}
            </li>
          ))}
        </ul>
      </Card>
      <Card>
        <h2 className="font-heading text-xl font-semibold">Become a marketer</h2>
        {e.eligible ? (
          <form
            className="mt-4 space-y-4"
            noValidate
            onSubmit={(ev) => {
              ev.preventDefault();
              join.run();
            }}
          >
            {join.error && !Object.keys(join.fields).length && (
              <Callout tone="danger">{join.error.message}</Callout>
            )}
            <Select
              label="State you work in"
              options={[
                { value: '', label: 'Choose your state' },
                ...NIGERIAN_STATES.map((s) => ({ value: s, label: s })),
              ]}
              value={state}
              error={join.fields.state}
              onChange={(ev) => {
                setState(ev.target.value);
                join.clearField('state');
              }}
            />
            <Checkbox
              checked={agree}
              onChange={(v) => {
                setAgree(v);
                join.clearField('acceptTerms');
              }}
              error={join.fields.acceptTerms}
            >
              I’ll only share my code honestly, and I understand The Nine Energy can suspend it.
            </Checkbox>
            <Button type="submit" leftIcon={Megaphone} loading={join.pending} fullWidth>
              Join as a marketer
            </Button>
          </form>
        ) : (
          <div className="mt-4 space-y-4">
            <Callout tone="info" icon={ShoppingCart}>
              Marketers are customers who already buy on The Nine Energy. Make {left} more
              successful purchase{left === 1 ? '' : 's'} to join.
            </Callout>
            <p className="text-sm text-muted" data-testid="marketer-progress">
              {e.purchases} of {e.minPurchases} purchases made
            </p>
            <Button as={Link} to="/app/services" variant="secondary">
              Buy something
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}

function Dashboard({ m, page, onPage }) {
  const toast = useToast();
  const [copied, setCopied] = useState(null);
  const link = `${window.location.origin}/signup?ref=${encodeURIComponent(m.code)}`;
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
    const text = `Pay for airtime, data, electricity and TV in seconds with The Nine Energy. Sign up with my code ${m.code}:`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'The Nine Energy', text, url: link });
      } catch {
        /* dismissed */
      }
    } else copy('link', `${text} ${link}`);
  };
  const copyIcon = (what) =>
    copied === what ? (
      <Check className="h-5 w-5 text-success" aria-hidden />
    ) : (
      <Copy className="h-5 w-5" aria-hidden />
    );
  return (
    <>
      {m.status !== 'active' && (
        <Callout tone="warning" title="Your marketer code is suspended">
          New sign-ups can’t use it. Contact support if you think this is a mistake.
        </Callout>
      )}
      <Card className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <p className="text-sm text-muted">Your marketer code</p>
            <div className="flex items-center gap-2">
              <span
                className="flex-1 rounded-xl border border-dashed border-primary/60 bg-primary/5 px-4 py-3 text-center font-heading text-2xl font-bold tracking-[0.2em] text-primary"
                data-testid="marketer-code"
              >
                {m.code}
              </span>
              <Button
                variant="secondary"
                size="icon"
                onClick={() => copy('code', m.code)}
                aria-label="Copy code"
              >
                {copyIcon('code')}
              </Button>
            </div>
          </div>
          <div className="min-w-0 space-y-2">
            <p className="text-sm text-muted">Sign-up link</p>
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
                {copyIcon('link')}
              </Button>
            </div>
          </div>
        </div>
        <Button leftIcon={Share2} onClick={share}>
          Share
        </Button>
        <p aria-live="polite" className="sr-only">
          {copied ? 'Copied' : ''}
        </p>
      </Card>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard icon={Users} label="Signed up" value={String(m.counts.total)} />
        <StatCard icon={UserCheck} label="Active (bought)" value={String(m.counts.active)} />
        <StatCard icon={Clock} label="Not bought yet" value={String(m.counts.pending)} />
        <StatCard icon={Megaphone} label="This month" value={String(m.counts.thisMonth)} />
      </div>
      <Card>
        <h2 className="mb-4 font-heading text-xl font-semibold">People you signed up</h2>
        {m.items.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No sign-ups yet"
            description="People who create an account with your code appear here."
          />
        ) : (
          <>
            <ul className="divide-y divide-line">
              {m.items.map((u, i) => (
                <li key={i} className="flex items-center justify-between gap-3 py-3">
                  <div>
                    <p className="font-medium">{u.name}</p>
                    <p className="text-sm text-muted">{formatLagos(u.joinedAt)}</p>
                  </div>
                  <Badge tone={u.hasPurchased ? 'success' : 'neutral'}>
                    {u.hasPurchased ? 'Active' : 'Not bought yet'}
                  </Badge>
                </li>
              ))}
            </ul>
            <Pagination page={page} pageSize={m.pageSize} total={m.counts.total} onPage={onPage} />
          </>
        )}
      </Card>
    </>
  );
}

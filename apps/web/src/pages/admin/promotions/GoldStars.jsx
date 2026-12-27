import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import {
  Badge,
  Button,
  Callout,
  Card,
  DataTable,
  Drawer,
  Input,
  Modal,
  Skeleton,
  StatCard,
  useToast,
} from '../../../components/ui/index.js';
import { ActionModal, Pagination, TextArea, useDebounced } from '../../../components/admin/kit.jsx';
import { useBootstrap } from '../../../lib/queries.js';
import { api } from '../../../lib/api.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { formatLagos } from '../../../lib/wallet.js';
import { StarRow } from '../../app/Stars.jsx';

const KIND = {
  star: 'Star moved',
  funding_full: 'Top-up (stars already gold)',
  entry: 'Posted an entry',
};

function NewDraw({ open, onClose, onSaved }) {
  const [f, setF] = useState({ title: '', prize: '', winners: '1', closesAt: '' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = useSubmit(async () => {
    const out = await api('/admin/stars/draws', {
      method: 'POST',
      body: {
        title: f.title,
        prize: f.prize,
        winners: Number(f.winners),
        closesAt: f.closesAt ? new Date(f.closesAt).toISOString() : '',
      },
    });
    setF({ title: '', prize: '', winners: '1', closesAt: '' });
    onSaved(out);
    onClose();
  });
  const err = save.fields;
  return (
    <Modal
      open={open}
      onClose={() => !save.pending && onClose()}
      title="New draw"
      description="Customers with five gold stars post entries until it closes. Then you run the draw and the system picks the winners at random."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.pending}>
            Cancel
          </Button>
          <Button loading={save.pending} onClick={() => save.run()}>
            Open draw
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {save.error && !Object.keys(err).length && (
          <Callout tone="danger">{save.error.message}</Callout>
        )}
        <Input
          label="Title"
          required
          maxLength={100}
          value={f.title}
          error={err.title}
          onChange={set('title')}
        />
        <TextArea
          label="Prize"
          required
          rows={2}
          maxLength={500}
          value={f.prize}
          error={err.prize}
          onChange={set('prize')}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Winners"
            required
            type="number"
            min={1}
            value={f.winners}
            error={err.winners}
            onChange={set('winners')}
          />
          <Input
            label="Entries close"
            required
            type="datetime-local"
            value={f.closesAt}
            error={err.closesAt}
            onChange={set('closesAt')}
          />
        </div>
      </div>
    </Modal>
  );
}

function History({ userId, onClose }) {
  const q = useQuery({
    queryKey: ['admin', 'stars', 'customer', userId],
    queryFn: () => api(`/admin/stars/customers/${userId}`),
    enabled: Boolean(userId),
  });
  const h = q.data;
  return (
    <Drawer
      open={Boolean(userId)}
      onClose={onClose}
      side="right"
      width="w-full max-w-md"
      title={h ? h.name : 'Customer'}
    >
      {!h ? (
        <Skeleton className="h-64" />
      ) : (
        <div className="space-y-4">
          <StarRow stars={h.stars} />
          <p className="text-sm text-muted">
            {h.steps} of 15 steps now · {h.entries} {h.entries === 1 ? 'entry' : 'entries'} so far
          </p>
          <ol className="space-y-3" aria-label="History">
            {h.events.map((e, i) => (
              <li key={i} className="rounded-input border border-line p-3 text-sm">
                <p className="font-medium">
                  {KIND[e.kind]}
                  {e.kind === 'star' ? ` · step ${e.stepsAfter} of 15` : ''}
                </p>
                <p className="text-muted">
                  {formatLagos(e.at)}
                  {e.funding ? ` · ${formatNaira(e.funding.amount)} (${e.funding.reference})` : ''}
                  {e.draw ? ` · ${e.draw}` : ''}
                </p>
              </li>
            ))}
          </ol>
        </div>
      )}
    </Drawer>
  );
}

/** Admin › Promotions › Gold Stars: everyone's progress, and the draws. */
export default function GoldStars() {
  const qc = useQueryClient();
  const toast = useToast();
  const boot = useBootstrap();
  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(null);
  const [creating, setCreating] = useState(false);
  const [action, setAction] = useState(null);
  const progress = useQuery({
    queryKey: ['admin', 'stars', 'progress', q, page],
    queryFn: () =>
      api(`/admin/stars/progress?${new URLSearchParams({ ...(q && { q }), page: String(page) })}`),
    placeholderData: (p) => p,
  });
  const draws = useQuery({
    queryKey: ['admin', 'stars', 'draws'],
    queryFn: () => api('/admin/stars/draws'),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin', 'stars'] });
  const running = boot.data?.features?.goldStars;
  const s = progress.data?.summary;
  const columns = [
    {
      key: 'name',
      header: 'Customer',
      primary: true,
      render: (r) => (
        <button
          type="button"
          onClick={() => setOpen(r.userId)}
          className="block min-w-0 text-left hover:text-primary"
        >
          <span className="block truncate font-medium">{r.name}</span>
          <span className="block truncate text-xs text-muted">{r.email}</span>
        </button>
      ),
    },
    {
      key: 'stars',
      header: 'Stars now',
      render: (r) => (
        <span className="text-sm">
          {r.steps} of 15 · {r.stars.filter((c) => c === 'gold').length} gold
        </span>
      ),
    },
    {
      key: 'entries',
      header: 'Entries',
      render: (r) => <span className="text-sm">{r.entries}</span>,
    },
    {
      key: 'updated',
      header: 'Last activity',
      hideOnMobile: true,
      render: (r) => <span className="text-sm text-muted">{formatLagos(r.updatedAt)}</span>,
    },
  ];
  return (
    <div className="space-y-6">
      {!running && (
        <Callout tone="warning">
          Gold Stars is switched off, so no stars move and customers can’t enter. A prize draw tied
          to top-ups needs regulatory approval: add the terms & conditions link and permit number,
          then switch it on in{' '}
          <Link to="/admin/settings" className="underline">
            Settings
          </Link>
          .
        </Callout>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Customers collecting" value={s ? s.customers.toLocaleString() : '…'} />
        <StatCard label="All five gold now" value={s ? s.allGold.toLocaleString() : '…'} />
        <StatCard label="Entries posted" value={s ? s.entries.toLocaleString() : '…'} />
      </div>

      <section aria-labelledby="draws-h" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="draws-h" className="font-heading text-xl font-semibold">
            Draws
          </h2>
          <Button leftIcon={Plus} onClick={() => setCreating(true)}>
            New draw
          </Button>
        </div>
        {draws.isError && <Callout tone="danger">{draws.error.message}</Callout>}
        {!draws.data ? (
          <Skeleton className="h-24" />
        ) : draws.data.items.length === 0 ? (
          <p className="text-muted">No draws yet.</p>
        ) : (
          <Card padded={false}>
            <ul className="divide-y divide-line" aria-label="Draws">
              {draws.data.items.map((d) => {
                const closed = new Date(d.closesAt) <= new Date();
                return (
                  <li key={d.id} className="flex flex-wrap items-start justify-between gap-3 p-4">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          tone={d.status === 'drawn' ? 'success' : closed ? 'warning' : 'info'}
                        >
                          {d.status === 'drawn'
                            ? 'Drawn'
                            : closed
                              ? 'Closed, ready to draw'
                              : 'Open'}
                        </Badge>
                        <span className="font-medium">{d.title}</span>
                      </div>
                      <p className="mt-1 text-sm text-muted">
                        Prize: {d.prize} · {d.winners} {d.winners === 1 ? 'winner' : 'winners'} ·{' '}
                        {d.entries} {d.entries === 1 ? 'entry' : 'entries'} · closes{' '}
                        {formatLagos(d.closesAt)}
                      </p>
                    </div>
                    {d.status === 'open' && closed && (
                      <Button
                        size="sm"
                        onClick={() =>
                          setAction({
                            title: 'Run this draw?',
                            body: `${d.title}: ${d.winners} ${d.winners === 1 ? 'winner' : 'winners'} picked at random from ${d.entries} entries. Winners are told straight away. This can’t be undone.`,
                            cta: 'Run draw',
                            run: () => api(`/admin/stars/draws/${d.id}/run`, { method: 'POST' }),
                          })
                        }
                      >
                        Run draw
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          </Card>
        )}
      </section>

      <section aria-labelledby="progress-h" className="space-y-3">
        <h2 id="progress-h" className="font-heading text-xl font-semibold">
          Everyone’s progress
        </h2>
        <div className="w-full sm:w-72">
          <Input
            aria-label="Search customers"
            type="search"
            placeholder="Name, email or phone"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <Card padded={false} className="p-4">
          <DataTable
            caption="Gold Stars progress"
            columns={columns}
            rowKey="userId"
            rows={progress.data?.items || []}
            loading={progress.isPending}
            empty={{
              title: 'No one yet',
              description: 'Customers appear here after their first qualifying top-up.',
            }}
          />
          {progress.data && (
            <Pagination page={page} pageSize={25} total={progress.data.total} onPage={setPage} />
          )}
        </Card>
      </section>

      <History userId={open} onClose={() => setOpen(null)} />
      <NewDraw
        open={creating}
        onClose={() => setCreating(false)}
        onSaved={() => {
          refresh();
          toast.success('Draw opened');
        }}
      />
      <ActionModal
        action={action}
        onClose={() => setAction(null)}
        onDone={(out) => {
          refresh();
          toast.success(
            out.winnersList.length
              ? `Winners: ${out.winnersList.map((w) => w.name).join(', ')}`
              : 'Draw run: there were no entries',
          );
        }}
      />
    </div>
  );
}

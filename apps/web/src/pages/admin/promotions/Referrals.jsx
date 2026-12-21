import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { UserPlus, BadgeCheck, Coins, Users } from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import {
  Card,
  Button,
  Input,
  Select,
  Callout,
  StatCard,
  DataTable,
  Badge,
  Skeleton,
  Toggle,
  useToast,
} from '../../../components/ui/index.js';
import { toKobo, fromKobo } from '../../../components/admin/kit.jsx';
import { api } from '../../../lib/api.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { formatLagos } from '../../../lib/wallet.js';

export default function Referrals() {
  const q = useQuery({ queryKey: ['admin', 'referrals'], queryFn: () => api('/admin/referrals') });
  if (q.isError) return <Callout tone="danger">{q.error.message}</Callout>;
  if (!q.data) return <Skeleton className="h-96" />;
  const { stats } = q.data;
  return (
    <div className="space-y-5">
      <ul className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-4">
        <li>
          <StatCard
            icon={UserPlus}
            label="Signed up with a code"
            value={stats.referred.toLocaleString()}
          />
        </li>
        <li>
          <StatCard
            icon={BadgeCheck}
            label="Bonuses paid"
            value={stats.credited.toLocaleString()}
          />
        </li>
        <li>
          <StatCard
            icon={Coins}
            label="Total paid out"
            value={formatNaira(stats.paid)}
            hint="From the promotions account"
          />
        </li>
        <li>
          <StatCard
            icon={Users}
            label="Skipped"
            value={stats.skipped.toLocaleString()}
            hint="Didn’t qualify or programme off"
          />
        </li>
      </ul>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <SettingsCard settings={q.data.settings} />
        <Card>
          <h2 className="mb-3 font-heading text-lg font-semibold">Top referrers</h2>
          {q.data.topReferrers.length ? (
            <ol className="divide-y divide-line">
              {q.data.topReferrers.map((u, i) => (
                <li key={u.id} className="flex items-center justify-between gap-3 py-2.5">
                  <Link to={`/admin/users/${u.id}`} className="min-w-0 truncate hover:text-primary">
                    <span className="mr-2 text-muted">{i + 1}.</span>
                    {u.name}
                  </Link>
                  <span className="shrink-0 text-sm tabular-nums text-muted">
                    {u.referred} {u.referred === 1 ? 'person' : 'people'}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-[15px] text-muted">Nobody has referred a friend yet.</p>
          )}
        </Card>
      </div>
      <Card padded={false} className="p-4">
        <h2 className="mb-3 px-1 font-heading text-lg font-semibold">Recent rewards</h2>
        <DataTable
          wide
          caption="Recent referral rewards"
          rows={q.data.recent}
          empty={{ title: 'No rewards yet', description: 'Bonuses appear here as they’re paid.' }}
          columns={[
            {
              key: 'referrer',
              header: 'Referrer',
              primary: true,
              render: (r) => (
                <Link to={`/admin/users/${r.referrer.id}`} className="hover:text-primary">
                  {r.referrer.name}
                </Link>
              ),
            },
            {
              key: 'referee',
              header: 'Friend',
              render: (r) => (
                <Link to={`/admin/users/${r.referee.id}`} className="hover:text-primary">
                  {r.referee.name}
                </Link>
              ),
            },
            {
              key: 'trigger',
              header: 'Trigger',
              hideOnMobile: true,
              render: (r) => (
                <span className="text-sm">
                  {r.trigger === 'first_purchase' ? 'First purchase' : 'First funding'} of{' '}
                  {formatNaira(r.triggerAmount)}
                </span>
              ),
            },
            {
              key: 'amount',
              header: 'Paid',
              align: 'right',
              render: (r) => (
                <span className="tabular-nums">
                  {formatNaira(r.referrerAmount + r.refereeAmount)}
                </span>
              ),
            },
            {
              key: 'status',
              header: 'Status',
              render: (r) =>
                r.status === 'credited' ? (
                  <Badge tone="success">Paid</Badge>
                ) : (
                  <Badge tone="neutral" title={r.note || undefined}>
                    Skipped
                  </Badge>
                ),
            },
            { key: 'at', header: 'When', render: (r) => formatLagos(r.createdAt) },
          ]}
        />
      </Card>
    </div>
  );
}

function SettingsCard({ settings }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState(() => ({
    enabled: settings.enabled,
    trigger: settings.trigger,
    minAmount: fromKobo(settings.minAmount),
    referrerBonus: fromKobo(settings.referrerBonus),
    refereeBonus: fromKobo(settings.refereeBonus),
  }));
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e?.target ? e.target.value : e }));
  const submit = useSubmit(async () => {
    const out = await api('/admin/referrals', {
      method: 'PUT',
      body: {
        enabled: f.enabled,
        trigger: f.trigger,
        minAmount: toKobo(f.minAmount) || 0,
        referrerBonus: toKobo(f.referrerBonus) || 0,
        refereeBonus: toKobo(f.refereeBonus) || 0,
      },
    });
    qc.setQueryData(['admin', 'referrals'], out);
    toast.success('Referral programme saved');
  });
  const fe = submit.fields;
  return (
    <Card>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="font-heading text-lg font-semibold">Programme rules</h2>
        <label className="flex items-center gap-3 text-[15px]">
          {f.enabled ? 'On' : 'Off'}
          <Toggle checked={f.enabled} onChange={set('enabled')} label="Referral programme on" />
        </label>
      </div>
      <div className="space-y-4">
        {submit.error && !Object.keys(fe).length && (
          <Callout tone="danger">{submit.error.message}</Callout>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Select
            label="Paid when the friend makes their"
            options={[
              { value: 'first_funding', label: 'First wallet funding' },
              { value: 'first_purchase', label: 'First purchase' },
            ]}
            value={f.trigger}
            onChange={set('trigger')}
          />
          <Input
            label="Of at least (₦)"
            type="number"
            inputMode="decimal"
            min="0"
            value={f.minAmount}
            onChange={set('minAmount')}
            error={fe.minAmount}
          />
          <Input
            label="Referrer gets (₦)"
            type="number"
            inputMode="decimal"
            min="0"
            max="10000"
            value={f.referrerBonus}
            onChange={set('referrerBonus')}
            error={fe.referrerBonus}
          />
          <Input
            label="Friend gets (₦)"
            type="number"
            inputMode="decimal"
            min="0"
            max="10000"
            value={f.refereeBonus}
            onChange={set('refereeBonus')}
            error={fe.refereeBonus}
          />
        </div>
        <p className="text-sm text-muted">
          Changes apply to rewards from now on. Bonuses already paid don’t change.
        </p>
        <Button onClick={() => submit.run()} loading={submit.pending}>
          Save rules
        </Button>
      </div>
    </Card>
  );
}

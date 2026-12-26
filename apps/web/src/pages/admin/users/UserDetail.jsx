import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Eye,
  Pencil,
  Ban,
  PauseCircle,
  PlayCircle,
  Unlock,
  KeyRound,
  ShieldOff,
  FileText,
  UserCog,
} from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import {
  Card,
  Button,
  Badge,
  StatusBadge,
  Callout,
  DataTable,
  Skeleton,
  Input,
  Select,
  Modal,
  useToast,
} from '../../../components/ui/index.js';
import {
  AdminPage,
  ActionModal,
  Facts,
  Tabs,
  Pagination,
  UserStatusBadge,
  TextArea,
} from '../../../components/admin/kit.jsx';
import { useCan, NoPermission } from '../../../components/admin/AdminGate.jsx';
import { api } from '../../../lib/api.js';
import { formatLagos } from '../../../lib/wallet.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';
import { cn } from '../../../lib/cn.js';
import { initials } from './UsersList.jsx';
import UserDeveloper from './UserDeveloper.jsx';
import { StaffModal } from '../settings/Roles.jsx';

const ROLE_LABEL = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  finance: 'Finance',
  support: 'Support',
  content_manager: 'Content Manager',
  operations: 'Operations',
};
const TIER_LABEL = { customer: 'Customer', agent: 'Agent', reseller: 'Reseller' };

export default function UserDetail() {
  const { id } = useParams();
  const can = useCan();
  const qc = useQueryClient();
  const toast = useToast();
  const [action, setAction] = useState(null);
  const [editing, setEditing] = useState(false);
  const [rolesOpen, setRolesOpen] = useState(false);
  const roleList = useQuery({
    queryKey: ['admin', 'roles'],
    queryFn: () => api('/admin/roles'),
    enabled: can('roles.manage'),
  });
  const [tab, setTab] = useState('transactions');
  const q = useQuery({
    queryKey: ['admin', 'user', id],
    queryFn: () => api(`/admin/users/${id}`),
    enabled: can('users.read'),
    retry: false,
  });
  const u = q.data?.user;
  useDocumentMeta(u ? `${u.name} | Users | Admin` : 'User | Admin');

  if (!can('users.read')) return <NoPermission />;
  if (q.isError)
    return (
      <AdminPage title="User" back={{ to: '/admin/users', label: 'Users' }}>
        <Callout tone="danger">{q.error.message}</Callout>
      </AdminPage>
    );
  if (!u)
    return (
      <div className="space-y-4">
        <Skeleton className="h-24" />
        <Skeleton className="h-64" />
      </div>
    );

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['admin', 'user', id] });
    qc.invalidateQueries({ queryKey: ['admin', 'users'] });
  };
  const post = (path, body) => api(`/admin/users/${id}/${path}`, { method: 'POST', body });
  const writable = can('users.write') && u.status !== 'deleted';

  const ACTIONS = {
    suspend: {
      title: `Suspend ${u.firstName}?`,
      body: 'They are signed out everywhere and can’t sign in until you reactivate the account. Their wallet balance stays as it is.',
      cta: 'Suspend account',
      tone: 'danger',
      reason: 'required',
      reasonHint: 'Sent to the customer and kept in the audit log.',
      run: (reason) => post('status', { status: 'suspended', reason }),
      done: 'Account suspended.',
    },
    ban: {
      title: `Ban ${u.firstName}?`,
      body: 'Use for confirmed fraud or abuse. They are signed out and can’t sign in. Settle any wallet balance separately.',
      cta: 'Ban account',
      tone: 'danger',
      reason: 'required',
      reasonHint: 'Sent to the customer and kept in the audit log.',
      run: (reason) => post('status', { status: 'banned', reason }),
      done: 'Account banned.',
    },
    reactivate: {
      title: `Reactivate ${u.firstName}?`,
      body: 'They can sign in and buy again. We’ll let them know by email.',
      cta: 'Reactivate',
      run: () => post('status', { status: 'active' }),
      done: 'Account reactivated.',
    },
    unlock: {
      title: 'Clear lockouts?',
      body: 'Resets failed sign-in and PIN attempts so they can try again now.',
      cta: 'Unlock',
      run: () => post('unlock'),
      done: 'Lockouts cleared.',
    },
    resetPin: {
      title: 'Reset transaction PIN?',
      body: 'Removes their PIN. They’ll set a new one with their password before the next purchase. Only do this after confirming who you’re talking to.',
      cta: 'Reset PIN',
      tone: 'danger',
      reason: 'required',
      reasonLabel: 'How did you verify the customer?',
      run: (reason) => post('reset-pin', { reason }),
      done: 'PIN reset. The customer has been told.',
    },
    reset2fa: {
      title: 'Turn off two-step sign-in?',
      body: 'For a lost phone. Signs them out everywhere and removes their authenticator and recovery codes. Only do this after confirming who you’re talking to.',
      cta: 'Turn off 2FA',
      tone: 'danger',
      reason: 'required',
      reasonLabel: 'How did you verify the customer?',
      run: (reason) => post('reset-2fa', { reason }),
      done: 'Two-step sign-in turned off.',
    },
  };
  const open = (k) => setAction({ ...ACTIONS[k], key: k });

  return (
    <AdminPage
      title={u.name}
      back={{ to: '/admin/users', label: 'Users' }}
      actions={
        <>
          {can('users.impersonate') && u.status !== 'deleted' && (
            <Button as={Link} to={`/admin/users/${id}/view-as`} variant="secondary">
              <Eye className="h-4 w-4" aria-hidden /> View as user
            </Button>
          )}
          {writable && (
            <Button variant="secondary" onClick={() => setEditing(true)}>
              <Pencil className="h-4 w-4" aria-hidden /> Edit
            </Button>
          )}
          {can('roles.manage') && u.status === 'active' && roleList.data && (
            <Button variant="secondary" onClick={() => setRolesOpen(true)}>
              <UserCog className="h-4 w-4" aria-hidden /> Roles
            </Button>
          )}
          {can('transactions.read') && (
            <Button as={Link} variant="secondary" to={`/admin/chat-orders?user=${u.id}`}>
              Chat orders
            </Button>
          )}
        </>
      }
    >
      <Card className="flex flex-col gap-5 md:flex-row md:items-center">
        {u.avatarUrl ? (
          <img src={u.avatarUrl} alt="" className="h-16 w-16 rounded-full object-cover" />
        ) : (
          <span
            aria-hidden
            className="grid h-16 w-16 shrink-0 place-items-center rounded-full bg-primary/15 font-heading text-xl font-bold text-primary"
          >
            {initials(u.name)}
          </span>
        )}
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <UserStatusBadge status={u.status} />
            <Badge tone="neutral">KYC tier {u.kycTier}</Badge>
            <Badge tone="neutral">{TIER_LABEL[u.tier]} pricing</Badge>
            {u.roles
              .filter((r) => r !== 'customer')
              .map((r) => (
                <Badge key={r} tone="info">
                  {ROLE_LABEL[r] ||
                    roleList.data?.items.find((x) => x.name === r)?.label ||
                    r.replace(/_/g, ' ')}
                </Badge>
              ))}
          </div>
          <p className="flex flex-col gap-x-3 text-[15px] text-muted sm:flex-row sm:flex-wrap">
            <span>
              Customer ID <span className="font-mono font-semibold text-white">{u.customerId}</span>
            </span>
            <span className="break-all">{u.email}</span>
            <span>{u.phone}</span>
            <span>Joined {formatLagos(u.createdAt).split(',')[0]}</span>
          </p>
        </div>
        {writable && (
          <div className="flex flex-wrap gap-2">
            {u.status === 'active' ? (
              <>
                <Button variant="secondary" size="sm" onClick={() => open('suspend')}>
                  <PauseCircle className="h-4 w-4" aria-hidden /> Suspend
                </Button>
                <Button variant="danger" size="sm" onClick={() => open('ban')}>
                  <Ban className="h-4 w-4" aria-hidden /> Ban
                </Button>
              </>
            ) : (
              <Button size="sm" onClick={() => open('reactivate')}>
                <PlayCircle className="h-4 w-4" aria-hidden /> Reactivate
              </Button>
            )}
          </div>
        )}
      </Card>

      {(u.status === 'suspended' || u.status === 'banned') && (
        <Callout tone={u.status === 'banned' ? 'danger' : 'warning'} title={`Account ${u.status}`}>
          {u.statusReason || 'No reason recorded.'}
          {u.statusChangedAt && ` · ${formatLagos(u.statusChangedAt)}`}
        </Callout>
      )}
      {u.deletion?.status === 'pending' && (
        <Callout tone="warning" title="Deletion requested">
          {u.firstName} asked us to delete their account on {formatLagos(u.deletion.createdAt)}
          {u.deletion.reason ? ` (“${u.deletion.reason}”)` : ''}.{' '}
          {can('users.write') && (
            <Link to="/admin/users/deletions" className="font-medium text-primary underline">
              Review the request
            </Link>
          )}
        </Callout>
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        <Card>
          <h2 className="mb-4 font-heading text-lg font-semibold">Wallet & activity</h2>
          <p className="text-sm text-muted">Wallet balance</p>
          <p className="mb-4 font-heading text-3xl font-bold tabular-nums">
            {formatNaira(u.wallet.balance)}
          </p>
          <Facts
            items={[
              ['Total funded', formatNaira(u.stats.funded)],
              ['Total spent', formatNaira(u.stats.spent)],
              ['Cashback earned', formatNaira(u.stats.cashback)],
              ['Orders', `${u.stats.orders} (${u.stats.failed} failed)`],
              ['Success rate', u.stats.successRate == null ? '—' : `${u.stats.successRate}%`],
              [
                'Spent today',
                u.dailyLimit
                  ? `${formatNaira(u.spentToday)} of ${formatNaira(u.dailyLimit)}`
                  : formatNaira(u.spentToday),
              ],
            ]}
          />
        </Card>
        <Card>
          <h2 className="mb-4 font-heading text-lg font-semibold">Profile</h2>
          <Facts
            items={[
              ['Email', u.emailVerified ? 'Verified' : 'Not verified'],
              ['Phone', u.phoneVerified ? 'Verified' : 'Not verified'],
              [
                'KYC',
                u.kycLabel && !u.kycLabel.includes(`Tier ${u.kycTier}`)
                  ? `Tier ${u.kycTier} · ${u.kycLabel}`
                  : `Tier ${u.kycTier}`,
              ],
              ['Pricing tier', TIER_LABEL[u.tier]],
              [
                'Referral code',
                <span key="rc" className="font-mono">
                  {u.referralCode}
                </span>,
              ],
              [
                'Referred by',
                u.referredBy ? (
                  <Link to={`/admin/users/${u.referredBy.id}`} className="text-primary underline">
                    {u.referredBy.name}
                  </Link>
                ) : (
                  '—'
                ),
              ],
              [
                'Signed up by marketer',
                u.marketer ? (
                  <Link to={`/admin/marketers/${u.marketer.id}`} className="text-primary underline">
                    {u.marketer.name} ({u.marketer.code})
                  </Link>
                ) : (
                  '—'
                ),
              ],
              ['Referrals', u.referrals],
              ...(u.legacy
                ? [
                    [
                      'From the old app',
                      `${u.imported ? 'Not confirmed yet' : 'Confirmed'} · ${u.legacy.orders} orders · balance ${formatNaira(u.legacy.balance || 0)}${u.legacy.status ? ` · ${u.legacy.status}` : ''}`,
                    ],
                  ]
                : []),
              ['Address', u.address],
              ['Last sign-in', u.lastLoginAt ? formatLagos(u.lastLoginAt) : 'Never'],
            ]}
          />
        </Card>
        <Card>
          <h2 className="mb-4 font-heading text-lg font-semibold">Security</h2>
          <Facts
            items={[
              [
                'Two-step sign-in',
                u.twoFactorMethod === 'none' ? (
                  <Badge tone="warning">Off</Badge>
                ) : (
                  <Badge tone="success">{u.twoFactorMethod.toUpperCase()}</Badge>
                ),
              ],
              [
                'Transaction PIN',
                !u.hasPin ? 'Not set' : u.pinLocked ? <Badge tone="danger">Locked</Badge> : 'Set',
              ],
              [
                'Sign-in',
                u.loginLocked ? (
                  <Badge tone="danger">Locked</Badge>
                ) : (
                  `${u.failedLogins} recent failures`
                ),
              ],
              ['Active sessions', u.sessions.length],
            ]}
          />
          {writable && (
            <div className="mt-5 flex flex-wrap gap-2">
              {(u.loginLocked || u.pinLocked) && (
                <Button size="sm" variant="secondary" onClick={() => open('unlock')}>
                  <Unlock className="h-4 w-4" aria-hidden /> Unlock
                </Button>
              )}
              {u.hasPin && (
                <Button size="sm" variant="secondary" onClick={() => open('resetPin')}>
                  <KeyRound className="h-4 w-4" aria-hidden /> Reset PIN
                </Button>
              )}
              {u.twoFactorMethod !== 'none' && (
                <Button size="sm" variant="secondary" onClick={() => open('reset2fa')}>
                  <ShieldOff className="h-4 w-4" aria-hidden /> Reset 2FA
                </Button>
              )}
            </div>
          )}
        </Card>
      </div>

      <div className="space-y-4">
        <Tabs
          label="User records"
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'transactions', label: 'Transactions' },
            can('wallet.read') && { value: 'wallet', label: 'Wallet ledger' },
            { value: 'kyc', label: 'KYC' },
            { value: 'logins', label: 'Sign-ins' },
            u.tier !== 'customer' && { value: 'api', label: 'API' },
          ].filter(Boolean)}
        />
        <Card padded={false} className="p-4" role="tabpanel">
          {tab === 'transactions' && <UserTransactions id={id} />}
          {tab === 'wallet' && <UserLedger id={id} />}
          {tab === 'kyc' && <UserKyc user={u} />}
          {tab === 'logins' && <UserLogins user={u} />}
          {tab === 'api' && <UserDeveloper id={id} />}
        </Card>
      </div>

      <ActionModal
        action={action}
        onClose={() => setAction(null)}
        onDone={(_, a) => {
          toast.success(a.done);
          refresh();
        }}
      />
      <EditUser user={u} open={editing} onClose={() => setEditing(false)} onSaved={refresh} />
      {rolesOpen && (
        <StaffModal
          roles={roleList.data?.items || []}
          member={{
            id: u.id,
            name: u.name,
            // Only staff roles are edited here; "customer" stays as it is.
            roles: u.roles
              .filter((name) => roleList.data?.items.some((r) => r.name === name && r.isStaff))
              .map((name) => ({ name })),
          }}
          onSaved={async () => {
            await qc.invalidateQueries({ queryKey: ['admin', 'user', id] });
            toast.success(`Roles updated for ${u.name}`);
          }}
          onClose={() => setRolesOpen(false)}
        />
      )}
    </AdminPage>
  );
}

function UserTransactions({ id }) {
  const [page, setPage] = useState(1);
  const q = useQuery({
    queryKey: ['admin', 'user', id, 'transactions', page],
    queryFn: () => api(`/admin/users/${id}/transactions?page=${page}`),
    placeholderData: (p) => p,
  });
  const columns = [
    {
      key: 'service',
      header: 'Service',
      primary: true,
      render: (t) => (
        <Link
          to={`/admin/transactions/${t.reference}`}
          className="block min-w-0 hover:text-primary"
        >
          <span className="block truncate font-medium">
            {t.service.shortName}
            {t.variation ? ` · ${t.variation}` : ''}
          </span>
          <span className="block truncate font-mono text-xs text-muted">{t.reference}</span>
        </Link>
      ),
    },
    { key: 'beneficiary', header: 'Beneficiary', render: (t) => t.beneficiary },
    {
      key: 'total',
      header: 'Amount',
      align: 'right',
      render: (t) => <span className="tabular-nums">{formatNaira(t.total)}</span>,
    },
    { key: 'status', header: 'Status', render: (t) => <StatusBadge status={t.status} /> },
    {
      key: 'date',
      header: 'Date',
      hideOnMobile: true,
      render: (t) => <span className="text-sm text-muted">{formatLagos(t.createdAt)}</span>,
    },
  ];
  return (
    <>
      <DataTable
        caption="Transactions"
        columns={columns}
        rows={q.data?.items || []}
        rowKey="reference"
        loading={q.isPending}
        empty={{ title: 'No transactions yet', description: 'Purchases will appear here.' }}
      />
      {q.data && <Pagination {...q.data} page={page} onPage={setPage} />}
    </>
  );
}

function UserLedger({ id }) {
  const [page, setPage] = useState(1);
  const q = useQuery({
    queryKey: ['admin', 'user', id, 'wallet', page],
    queryFn: () => api(`/admin/users/${id}/wallet?page=${page}`),
    placeholderData: (p) => p,
  });
  const columns = [
    {
      key: 'label',
      header: 'Entry',
      primary: true,
      render: (e) => (
        <span className="min-w-0">
          <span className="block truncate font-medium">{e.label}</span>
          <span className="block truncate font-mono text-xs text-muted">{e.reference}</span>
        </span>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      render: (e) => (
        <span className={cn('tabular-nums', e.amount >= 0 ? 'text-success' : 'text-white')}>
          {e.amount >= 0 ? '+' : '−'}
          {formatNaira(Math.abs(e.amount))}
        </span>
      ),
    },
    {
      key: 'after',
      header: 'Balance after',
      align: 'right',
      render: (e) => <span className="tabular-nums">{formatNaira(e.balanceAfter)}</span>,
    },
    {
      key: 'date',
      header: 'Date',
      hideOnMobile: true,
      render: (e) => <span className="text-sm text-muted">{formatLagos(e.createdAt)}</span>,
    },
  ];
  return (
    <>
      <DataTable
        caption="Wallet ledger"
        columns={columns}
        rows={q.data?.items || []}
        loading={q.isPending}
        empty={{ title: 'No wallet activity', description: 'Fundings and purchases show here.' }}
      />
      {q.data && <Pagination {...q.data} page={page} onPage={setPage} />}
    </>
  );
}

const ID_LABEL = {
  bvn: 'BVN',
  nin: 'NIN',
  passport: 'Passport',
  drivers_licence: 'Driver’s licence',
  voters_card: 'Voter’s card',
  nin_slip: 'NIN slip',
};

export function KycDocuments({ documents }) {
  if (!documents?.length) return null;
  return (
    <ul className="flex flex-wrap gap-2">
      {documents.map((d) => (
        <li key={d.id}>
          <a
            href={d.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 rounded-full border border-line px-3 py-1.5 text-sm hover:border-primary"
          >
            <FileText className="h-4 w-4" aria-hidden />
            {d.name}
          </a>
        </li>
      ))}
    </ul>
  );
}

function UserKyc({ user }) {
  if (!user.kyc.length)
    return <p className="p-2 text-[15px] text-muted">No verification submitted yet.</p>;
  return (
    <ul className="divide-y divide-line">
      {user.kyc.map((k) => (
        <li key={k.id} className="flex flex-col gap-2 p-2 py-4 md:flex-row md:items-start">
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-medium">
              Tier {k.tier} · {ID_LABEL[k.idType] || k.idType}
              {k.last4 ? ` ending ${k.last4}` : ''}
            </p>
            <p className="text-sm text-muted">
              Submitted {formatLagos(k.createdAt)}
              {k.provider ? ` · via ${k.provider}` : ''}
              {k.matchedName ? ` · name on record: ${k.matchedName}` : ''}
            </p>
            {k.address && <p className="text-sm text-muted">{k.address}</p>}
            {k.reviewedBy && (
              <p className="text-sm text-muted">
                Reviewed by {k.reviewedBy} {k.reviewNote ? `· “${k.reviewNote}”` : ''}
              </p>
            )}
            <KycDocuments documents={k.documents} />
          </div>
          <StatusBadge status={k.status} />
        </li>
      ))}
    </ul>
  );
}

function UserLogins({ user }) {
  const columns = [
    {
      key: 'at',
      header: 'When',
      primary: true,
      render: (l) => <span className="font-medium">{formatLagos(l.at)}</span>,
    },
    {
      key: 'result',
      header: 'Result',
      render: (l) =>
        l.success ? (
          <Badge tone="success">Signed in</Badge>
        ) : (
          <Badge tone="danger">{(l.reason || 'failed').replace(/_/g, ' ')}</Badge>
        ),
    },
    { key: 'ip', header: 'IP', render: (l) => <span className="font-mono text-sm">{l.ip}</span> },
    {
      key: 'ua',
      header: 'Device',
      hideOnMobile: true,
      render: (l) => (
        <span className="line-clamp-1 text-sm text-muted">
          {l.platform} · {l.userAgent || 'unknown'}
        </span>
      ),
    },
  ];
  return (
    <DataTable
      caption="Recent sign-ins"
      columns={columns}
      rows={user.logins.map((l, i) => ({ ...l, id: i }))}
      empty={{ title: 'No sign-ins yet', description: 'Sign-in attempts appear here.' }}
    />
  );
}

function EditUser({ user, open, onClose, onSaved }) {
  const can = useCan();
  const toast = useToast();
  const [form, setForm] = useState(null);
  const f = form || {
    firstName: user.firstName,
    lastName: user.lastName,
    tier: user.tier,
    kycTier: String(user.kycTier),
    reason: '',
  };
  const set = (k) => (e) => setForm({ ...f, [k]: e.target.value });
  const save = useSubmit(async () => {
    const body = {};
    if (f.firstName !== user.firstName) body.firstName = f.firstName;
    if (f.lastName !== user.lastName) body.lastName = f.lastName;
    if (f.tier !== user.tier) body.tier = f.tier;
    if (Number(f.kycTier) !== user.kycTier) body.kycTier = Number(f.kycTier);
    if (f.reason.trim()) body.reason = f.reason.trim();
    const r = await api(`/admin/users/${user.id}`, { method: 'PATCH', body });
    toast.success(r.changed.length ? 'Saved.' : 'Nothing changed.');
    onSaved();
    setForm(null);
    onClose();
  });
  const kycChanged = Number(f.kycTier) !== user.kycTier;
  return (
    <Modal
      open={open}
      onClose={() => !save.pending && (setForm(null), onClose())}
      title="Edit user"
      description="Changes are logged with your name."
      footer={
        <>
          <Button variant="secondary" onClick={() => (setForm(null), onClose())}>
            Cancel
          </Button>
          <Button loading={save.pending} onClick={() => save.run()}>
            Save changes
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {save.error && !Object.keys(save.fields).length && (
          <Callout tone="danger">{save.error.message}</Callout>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="First name" value={f.firstName} onChange={set('firstName')} />
          <Input label="Last name" value={f.lastName} onChange={set('lastName')} />
        </div>
        <Select
          label="Pricing tier"
          hint="Agents and resellers get the prices set for their tier."
          options={Object.entries(TIER_LABEL).map(([value, label]) => ({ value, label }))}
          value={f.tier}
          onChange={set('tier')}
        />
        {can('kyc.review') && (
          <Select
            label="KYC tier"
            hint="Sets the daily limit. Normally changed by verification."
            options={[1, 2, 3].map((n) => ({ value: String(n), label: `Tier ${n}` }))}
            value={f.kycTier}
            onChange={set('kycTier')}
          />
        )}
        <TextArea
          label={kycChanged ? 'Reason' : 'Reason (optional)'}
          required={kycChanged}
          value={f.reason}
          maxLength={255}
          onChange={set('reason')}
          error={save.fields.reason}
        />
      </div>
    </Modal>
  );
}

import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Mail, Pencil, UserMinus, UserPlus } from 'lucide-react';
import {
  Badge,
  Button,
  Callout,
  Card,
  DataTable,
  Input,
  Modal,
  Select,
  Skeleton,
  useToast,
} from '../../../components/ui/index.js';
import { ActionModal, AdminPage, Tabs } from '../../../components/admin/kit.jsx';
import { NoPermission, useAdminMe, useCan } from '../../../components/admin/AdminGate.jsx';
import { api, apiDownload } from '../../../lib/api.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { formatLagos } from '../../../lib/wallet.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';
import Roles from '../settings/Roles.jsx';

const STATUS = {
  active: ['Active', 'success'],
  invited: ['Invited', 'warning'],
  suspended: ['Suspended', 'danger'],
  banned: ['Banned', 'danger'],
};
const EMPTY = {
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  role: '',
  clearance: '2',
  title: '',
  sendInvite: true,
};

const roleOptions = (roles) => [
  { value: '', label: 'Choose an admin type' },
  ...roles.filter((r) => r.isStaff).map((r) => ({ value: r.name, label: r.label })),
];
const levelOptions = (levels) => levels.map(([v, l]) => ({ value: String(v), label: l }));

/** Invite a new admin, or edit one (admin type, role title, clearance). */
function AdminModal({ admin, roles, levels, onClose, onSaved }) {
  const editing = admin && admin !== 'new';
  const [f, setF] = useState(EMPTY);
  useEffect(() => {
    if (!admin) return;
    setF(
      editing
        ? {
            ...EMPTY,
            role: admin.roles[0]?.name || '',
            clearance: String(admin.clearance),
            title: admin.title || '',
          }
        : EMPTY,
    );
  }, [admin, editing]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = useSubmit(async () => {
    const out = editing
      ? await api(`/admin/admins/${admin.id}`, {
          method: 'PATCH',
          body: { role: f.role, clearance: Number(f.clearance), title: f.title },
        })
      : await api('/admin/admins', {
          method: 'POST',
          body: { ...f, clearance: Number(f.clearance) },
        });
    onSaved(out, editing);
    onClose();
  });
  const err = save.fields;
  return (
    <Modal
      open={Boolean(admin)}
      onClose={() => !save.pending && onClose()}
      title={editing ? `Edit ${admin.name}` : 'Invite new admin'}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.pending}>
            Cancel
          </Button>
          <Button loading={save.pending} onClick={() => save.run()}>
            {editing ? 'Save' : 'Invite admin'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {save.error && !Object.keys(err).length && (
          <Callout tone="danger">{save.error.message}</Callout>
        )}
        {!editing && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="First name"
                required
                maxLength={80}
                autoComplete="off"
                value={f.firstName}
                error={err.firstName}
                onChange={set('firstName')}
              />
              <Input
                label="Last name"
                required
                maxLength={80}
                autoComplete="off"
                value={f.lastName}
                error={err.lastName}
                onChange={set('lastName')}
              />
            </div>
            <Input
              label="Email address"
              required
              type="email"
              maxLength={190}
              autoComplete="off"
              value={f.email}
              error={err.email}
              hint="If they already have a customer account with this email, it becomes their admin account too."
              onChange={set('email')}
            />
          </>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Select
            label="Admin type"
            required
            options={roleOptions(roles)}
            value={f.role}
            error={err.role}
            hint="Decides which features they can see and use."
            onChange={set('role')}
          />
          <Select
            label="Clearance level"
            required
            options={levelOptions(levels)}
            value={f.clearance}
            error={err.clearance}
            hint="Admins only manage people below their own level."
            onChange={set('clearance')}
          />
        </div>
        <Input
          label="Role title"
          required
          maxLength={100}
          value={f.title}
          error={err.title}
          placeholder="e.g. General Manager, Section Manager, Depot Manager"
          hint="Their job title or position."
          onChange={set('title')}
        />
        {!editing && (
          <>
            <Input
              label="Phone number"
              type="tel"
              inputMode="tel"
              maxLength={20}
              value={f.phone}
              error={err.phone}
              hint="Optional."
              onChange={set('phone')}
            />
            <label className="flex items-start gap-3 rounded-input border border-line p-3 text-[15px]">
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 accent-[#FFC300]"
                checked={f.sendInvite}
                onChange={(e) => setF({ ...f, sendInvite: e.target.checked })}
              />
              <span>
                Send invitation email
                <span className="block text-sm text-muted">
                  They get a link to set their password (valid for 7 days), then sign in and set up
                  two-step sign-in.
                </span>
              </span>
            </label>
          </>
        )}
      </div>
    </Modal>
  );
}

function Admins() {
  const qc = useQueryClient();
  const toast = useToast();
  const me = useAdminMe();
  const list = useQuery({ queryKey: ['admin', 'admins'], queryFn: () => api('/admin/admins') });
  const roles = useQuery({ queryKey: ['admin', 'roles'], queryFn: () => api('/admin/roles') });
  const [editing, setEditing] = useState(null);
  const [action, setAction] = useState(null);
  const [q, setQ] = useState('');
  const [exporting, setExporting] = useState(false);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['admin', 'admins'] });
    qc.invalidateQueries({ queryKey: ['admin', 'staff'] });
    qc.invalidateQueries({ queryKey: ['admin', 'roles'] });
  };
  const exportCsv = async () => {
    setExporting(true);
    try {
      await apiDownload('/admin/admins/export.csv', 'admins.csv');
      toast.success('Export downloaded.');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setExporting(false);
    }
  };
  if (list.isPending || roles.isPending) return <Skeleton className="h-96" />;
  const err = list.error || roles.error;
  if (err) return <Callout tone="danger">{err.message}</Callout>;
  const myId = me.data?.user?.id;
  const levels = list.data.clearance;
  const levelName = Object.fromEntries(levels);
  const term = q.trim().toLowerCase();
  const rows = list.data.items.filter(
    (a) =>
      !term ||
      [a.name, a.email, a.title || '', ...a.roles.map((r) => r.label)].some((v) =>
        v.toLowerCase().includes(term),
      ),
  );
  const columns = [
    {
      key: 'name',
      header: 'Admin',
      primary: true,
      render: (a) => (
        <span className="block min-w-0">
          <span className="block truncate font-medium">{a.name}</span>
          <span className="block truncate text-xs text-muted">{a.email}</span>
        </span>
      ),
    },
    {
      key: 'type',
      header: 'Admin type',
      render: (a) => (
        <span className="flex flex-wrap gap-1">
          {a.roles.map((r) => (
            <Badge key={r.name} tone="info">
              {r.label}
            </Badge>
          ))}
        </span>
      ),
    },
    {
      key: 'title',
      header: 'Role title',
      render: (a) => <span className="text-sm">{a.title || '—'}</span>,
    },
    {
      key: 'clearance',
      header: 'Clearance',
      hideOnMobile: true,
      render: (a) => <span className="text-sm">{levelName[a.clearance] || a.clearance}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (a) => {
        const [label, tone] = STATUS[a.status] || [a.status, 'neutral'];
        return <Badge tone={tone}>{label}</Badge>;
      },
    },
    {
      key: 'last',
      header: 'Last sign-in',
      hideOnMobile: true,
      render: (a) => (
        <span className="text-sm text-muted">
          {a.lastLoginAt ? formatLagos(a.lastLoginAt) : 'Never'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (a) =>
        a.id === myId ? (
          <span className="text-xs text-muted">You</span>
        ) : (
          <span className="flex gap-1">
            <Button
              size="icon"
              variant="ghost"
              aria-label={`Edit ${a.name}`}
              onClick={() => setEditing(a)}
            >
              <Pencil className="h-4 w-4" aria-hidden />
            </Button>
            {a.status === 'invited' && (
              <Button
                size="icon"
                variant="ghost"
                aria-label={`Resend invitation to ${a.name}`}
                onClick={() =>
                  setAction({
                    title: 'Resend the invitation?',
                    body: `A new set-your-password link goes to ${a.email}. Earlier links still work until they expire.`,
                    cta: 'Resend',
                    done: 'Invitation sent',
                    run: () => api(`/admin/admins/${a.id}/resend-invite`, { method: 'POST' }),
                  })
                }
              >
                <Mail className="h-4 w-4" aria-hidden />
              </Button>
            )}
            <Button
              size="icon"
              variant="ghost"
              aria-label={`Remove admin access for ${a.name}`}
              onClick={() =>
                setAction({
                  title: 'Remove admin access?',
                  body: `${a.name} is signed out of the admin console straight away. Their customer account stays.`,
                  cta: 'Remove access',
                  tone: 'danger',
                  done: 'Admin access removed',
                  run: () => api(`/admin/admins/${a.id}`, { method: 'DELETE' }),
                })
              }
            >
              <UserMinus className="h-4 w-4" aria-hidden />
            </Button>
          </span>
        ),
    },
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="w-full sm:w-72">
          <Input
            aria-label="Search admins"
            type="search"
            placeholder="Search admins…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" leftIcon={Download} loading={exporting} onClick={exportCsv}>
            Export admins
          </Button>
          <Button leftIcon={UserPlus} onClick={() => setEditing('new')}>
            Invite new admin
          </Button>
        </div>
      </div>
      <Card padded={false} className="p-4">
        <DataTable
          caption="Admins"
          columns={columns}
          rows={rows}
          empty={{ title: 'No admins match', description: 'Try another name or email.' }}
        />
      </Card>
      <AdminModal
        admin={editing}
        roles={roles.data.items}
        levels={levels}
        onClose={() => setEditing(null)}
        onSaved={(out, edited) => {
          refresh();
          toast.success(edited ? 'Admin updated' : `${out.name} invited`);
        }}
      />
      <ActionModal
        action={action}
        onClose={() => setAction(null)}
        onDone={(_o, a) => {
          refresh();
          toast.success(a.done);
        }}
      />
    </div>
  );
}

/**
 * Admin › Admin management: who can use the admin console. Invite admins and staff, give
 * each an admin type (a role: the features they see), a role title and a clearance level.
 */
export default function AdminManagement() {
  useDocumentMeta('Admin management | Admin');
  const can = useCan();
  const [params, setParams] = useSearchParams();
  if (!can('roles.manage')) return <NoPermission />;
  const tab = params.get('tab') === 'roles' ? 'roles' : 'admins';
  return (
    <AdminPage
      title="Admin management"
      description="Invite admins and staff, choose what each can see and do, and remove access. Each person only sees the features their admin type allows."
    >
      <Tabs
        label="Admin management"
        value={tab}
        onChange={(v) => setParams(v === 'admins' ? {} : { tab: v }, { replace: true })}
        tabs={[
          { value: 'admins', label: 'Admins' },
          { value: 'roles', label: 'Admin types & access' },
        ]}
      />
      <div role="tabpanel" aria-label={tab === 'roles' ? 'Admin types & access' : 'Admins'}>
        {tab === 'roles' ? <Roles rolesOnly /> : <Admins />}
      </div>
    </AdminPage>
  );
}

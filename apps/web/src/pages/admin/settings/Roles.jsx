import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, Plus, Trash2, UserPlus, Users } from 'lucide-react';
import {
  Card,
  Button,
  Input,
  Callout,
  Skeleton,
  Badge,
  Modal,
  DataTable,
} from '../../../components/ui/index.js';
import { ActionModal, TextArea } from '../../../components/admin/kit.jsx';
import { useAdminMe } from '../../../components/admin/AdminGate.jsx';
import { api } from '../../../lib/api.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { formatLagos } from '../../../lib/wallet.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';

function PermissionPicker({ catalogue, value, onChange, disabled }) {
  const set = new Set(value);
  const toggle = (k) => {
    const next = new Set(set);
    if (next.has(k)) next.delete(k);
    else next.add(k);
    onChange([...next].sort());
  };
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {catalogue.map((g) => (
        <fieldset key={g.group} className="space-y-2 rounded-xl border border-line p-3">
          <legend className="px-1 text-sm font-semibold capitalize">{g.group}</legend>
          {g.items.map((p) => (
            <label key={p.key} className="flex items-start gap-3 text-[15px]">
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 accent-[#FFC300]"
                checked={set.has(p.key)}
                disabled={disabled}
                onChange={() => toggle(p.key)}
              />
              <span>
                {p.label}
                <span className="block font-mono text-xs text-muted">{p.key}</span>
              </span>
            </label>
          ))}
        </fieldset>
      ))}
    </div>
  );
}

function RoleModal({ role, catalogue, onClose }) {
  const qc = useQueryClient();
  const creating = !role.id;
  const [form, setForm] = useState({
    name: role.name || '',
    label: role.label || '',
    description: role.description || '',
    permissions: role.permissions || [],
  });
  const save = useSubmit(async () => {
    const body = creating
      ? form
      : role.isSystem
        ? { permissions: form.permissions }
        : { label: form.label, description: form.description, permissions: form.permissions };
    const out = await api(creating ? '/admin/roles' : `/admin/roles/${role.id}`, {
      method: creating ? 'POST' : 'PATCH',
      body,
    });
    await qc.invalidateQueries({ queryKey: ['admin', 'roles'] });
    onClose();
    return out;
  });
  const locked = role.locked;
  return (
    <Modal
      open
      size="lg"
      onClose={() => !save.pending && onClose()}
      title={creating ? 'New role' : role.label}
      description={
        locked
          ? 'Super Admin always has every permission.'
          : role.isSystem
            ? 'Built-in role: you can change its permissions, not its name.'
            : 'Custom role.'
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.pending}>
            {locked ? 'Close' : 'Cancel'}
          </Button>
          {!locked && (
            <Button loading={save.pending} onClick={() => save.run()}>
              {creating ? 'Create role' : 'Save'}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {save.error && <Callout tone="danger">{save.error.message}</Callout>}
        {creating && (
          <Input
            label="Key"
            hint="Lower-case letters, numbers and underscores, e.g. field_agent"
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value.toLowerCase() }))}
            error={save.fields.name}
          />
        )}
        {!role.isSystem && (
          <>
            <Input
              label="Name"
              value={form.label}
              onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))}
              error={save.fields.label}
            />
            <TextArea
              label="Description"
              rows={2}
              maxLength={255}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            />
          </>
        )}
        {save.fields.permissions && (
          <p role="alert" className="text-sm text-danger">
            {save.fields.permissions}
          </p>
        )}
        <PermissionPicker
          catalogue={catalogue}
          value={form.permissions}
          disabled={locked}
          onChange={(permissions) => setForm((f) => ({ ...f, permissions }))}
        />
      </div>
    </Modal>
  );
}

export function StaffModal({ roles, member, onClose, onSaved }) {
  const qc = useQueryClient();
  const [email, setEmail] = useState(member?.email || '');
  const [picked, setPicked] = useState(member ? member.roles.map((r) => r.name) : []);
  const save = useSubmit(async () => {
    const out = await api('/admin/staff', {
      method: 'PUT',
      body: member ? { userId: member.id, roles: picked } : { email: email.trim(), roles: picked },
    });
    await qc.invalidateQueries({ queryKey: ['admin', 'staff'] });
    await qc.invalidateQueries({ queryKey: ['admin', 'roles'] });
    await onSaved?.();
    onClose();
    return out;
  });
  const staffRoles = roles.filter((r) => r.isStaff);
  return (
    <Modal
      open
      size="md"
      onClose={() => !save.pending && onClose()}
      title={member ? `Roles for ${member.name}` : 'Add staff member'}
      description={
        member
          ? 'Removing every role ends their admin access and signs them out.'
          : 'The person must already have a customer account. They’ll be asked to set up two-step sign-in.'
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.pending}>
            Cancel
          </Button>
          <Button
            loading={save.pending}
            variant={member && !picked.length ? 'danger' : 'primary'}
            disabled={!member && (!picked.length || !email.trim())}
            onClick={() => save.run()}
          >
            {member && !picked.length ? 'Remove access' : 'Save'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {save.error && <Callout tone="danger">{save.error.message}</Callout>}
        {!member && (
          <Input
            label="Email"
            type="email"
            autoComplete="off"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={save.fields.email}
          />
        )}
        <fieldset className="space-y-2">
          <legend className="mb-1 text-[15px] font-medium">Roles</legend>
          {staffRoles.map((r) => (
            <label
              key={r.name}
              className="flex items-start gap-3 rounded-xl border border-line p-3"
            >
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 accent-[#FFC300]"
                checked={picked.includes(r.name)}
                onChange={(e) =>
                  setPicked((p) =>
                    e.target.checked ? [...p, r.name] : p.filter((x) => x !== r.name),
                  )
                }
              />
              <span>
                <span className="font-medium">{r.label}</span>
                {r.description && <span className="block text-sm text-muted">{r.description}</span>}
              </span>
            </label>
          ))}
        </fieldset>
      </div>
    </Modal>
  );
}

/** Roles and what each can do; `rolesOnly` hides the staff list (Admin management has it). */
export default function Roles({ rolesOnly = false }) {
  useDocumentMeta(rolesOnly ? 'Admin management | Admin' : 'Roles & staff | Admin');
  const qc = useQueryClient();
  const me = useAdminMe();
  const roles = useQuery({ queryKey: ['admin', 'roles'], queryFn: () => api('/admin/roles') });
  const staff = useQuery({ queryKey: ['admin', 'staff'], queryFn: () => api('/admin/staff') });
  const [editRole, setEditRole] = useState(null);
  const [editStaff, setEditStaff] = useState(null);
  const [action, setAction] = useState(null);
  if (roles.isPending || staff.isPending) return <Skeleton className="h-96" />;
  const err = roles.error || staff.error;
  if (err) return <Callout tone="danger">{err.message}</Callout>;
  const myId = me.data?.user?.id;
  const items = roles.data.items.filter((r) => r.isStaff || r.name !== 'customer');

  return (
    <div className="space-y-8">
      <section aria-labelledby="roles-h" className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="roles-h" className="font-heading text-xl font-semibold">
              Roles
            </h2>
            <p className="text-[15px] text-muted">What each kind of staff member can see and do.</p>
          </div>
          <Button size="sm" leftIcon={Plus} onClick={() => setEditRole({})}>
            New role
          </Button>
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 [&>*]:min-w-0">
          {items.map((r) => (
            <Card key={r.id} as="article" aria-label={r.label} className="flex flex-col gap-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="font-heading text-lg font-semibold">{r.label}</h3>
                  <p className="font-mono text-xs text-muted">{r.name}</p>
                </div>
                {r.locked ? (
                  <Badge tone="neutral">
                    <Lock className="mr-1 inline h-3 w-3" aria-hidden />
                    Locked
                  </Badge>
                ) : (
                  <Badge tone={r.isSystem ? 'info' : 'primary'}>
                    {r.isSystem ? 'Built-in' : 'Custom'}
                  </Badge>
                )}
              </div>
              {r.description && <p className="text-[15px] text-muted">{r.description}</p>}
              <p className="flex items-center gap-4 text-sm text-white/85">
                <span className="flex items-center gap-1.5">
                  <Users className="h-4 w-4" aria-hidden />
                  {r.members} {r.members === 1 ? 'member' : 'members'}
                </span>
                <span>{r.permissions.length} permissions</span>
              </p>
              <div className="mt-auto flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={() => setEditRole(r)}>
                  {r.locked ? 'View permissions' : 'Edit permissions'}
                </Button>
                {!r.isSystem && (
                  <Button
                    size="sm"
                    variant="ghost"
                    leftIcon={Trash2}
                    disabled={r.members > 0}
                    title={r.members ? 'Remove its members first' : undefined}
                    onClick={() =>
                      setAction({
                        title: `Delete ${r.label}?`,
                        body: 'The role and its permissions are removed. This can’t be undone.',
                        cta: 'Delete role',
                        tone: 'danger',
                        run: () => api(`/admin/roles/${r.id}`, { method: 'DELETE' }),
                      })
                    }
                  >
                    Delete
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      </section>

      {!rolesOnly && (
        <section aria-labelledby="staff-h" className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="staff-h" className="font-heading text-xl font-semibold">
                Staff
              </h2>
              <p className="text-[15px] text-muted">
                Only a Super Admin can grant or remove Super Admin.
              </p>
            </div>
            <Button size="sm" leftIcon={UserPlus} onClick={() => setEditStaff('new')}>
              Add staff
            </Button>
          </div>
          <Card>
            <DataTable
              wide
              rowKey="id"
              caption="Staff members"
              columns={[
                {
                  key: 'name',
                  header: 'Name',
                  primary: true,
                  render: (s) => (
                    <Link to={`/admin/users/${s.id}`} className="font-medium hover:underline">
                      {s.name}
                      <span className="block text-sm font-normal text-muted">{s.email}</span>
                    </Link>
                  ),
                },
                {
                  key: 'roles',
                  header: 'Roles',
                  render: (s) => (
                    <span className="flex flex-wrap gap-1.5">
                      {s.roles.map((r) => (
                        <Badge key={r.name} tone={r.name === 'super_admin' ? 'primary' : 'neutral'}>
                          {r.label}
                        </Badge>
                      ))}
                    </span>
                  ),
                },
                {
                  key: 'twoFactor',
                  header: 'Two-step',
                  render: (s) => (
                    <Badge tone={s.twoFactor ? 'success' : 'warning'}>
                      {s.twoFactor ? 'On' : 'Not set up'}
                    </Badge>
                  ),
                },
                {
                  key: 'lastLoginAt',
                  header: 'Last sign-in',
                  render: (s) => (s.lastLoginAt ? formatLagos(s.lastLoginAt) : 'Never'),
                },
                {
                  key: 'actions',
                  header: <span className="sr-only">Actions</span>,
                  render: (s) =>
                    s.id === myId ? (
                      <span className="text-sm text-muted">You</span>
                    ) : (
                      <Button size="sm" variant="secondary" onClick={() => setEditStaff(s)}>
                        Change roles
                      </Button>
                    ),
                },
              ]}
              rows={staff.data.items}
              empty={{
                title: 'No staff yet',
                description: 'Add someone with an existing account.',
              }}
            />
          </Card>
        </section>
      )}

      {editRole && (
        <RoleModal
          role={editRole}
          catalogue={roles.data.permissions}
          onClose={() => setEditRole(null)}
        />
      )}
      {editStaff && (
        <StaffModal
          roles={roles.data.items}
          member={editStaff === 'new' ? null : editStaff}
          onClose={() => setEditStaff(null)}
        />
      )}
      <ActionModal
        action={action}
        onClose={() => setAction(null)}
        onDone={() => qc.invalidateQueries({ queryKey: ['admin', 'roles'] })}
      />
    </div>
  );
}

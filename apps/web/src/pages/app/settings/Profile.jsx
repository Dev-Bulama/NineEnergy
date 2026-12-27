import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { UserRound, Camera, Trash2, MapPin, AlertTriangle } from 'lucide-react';
import { Button, Input, Callout, Modal, Skeleton, useToast } from '../../../components/ui/index.js';
import { PasswordInput } from '../../../components/auth/fields.jsx';
import { Section } from '../Security.jsx';
import { Avatar } from '../../../components/app/AppLayout.jsx';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../lib/auth.jsx';
import { useSubmit } from '../../../lib/useSubmit.js';
import { readAsBase64 } from '../../../lib/files.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';

export default function Profile() {
  useDocumentMeta('Profile | The Nine Energy');
  const q = useQuery({
    queryKey: ['profile'],
    queryFn: ({ signal }) => api('/profile', { signal }),
  });
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-heading text-3xl font-bold">Profile</h1>
        <p className="mt-2 text-muted">Your name, photo and address.</p>
      </div>
      {q.isPending ? (
        <Skeleton className="h-72" />
      ) : q.isError ? (
        <Callout tone="danger">We couldn’t load your profile.</Callout>
      ) : (
        <>
          <PhotoSection />
          <DetailsSection data={q.data} />
          <DeletionSection />
        </>
      )}
    </div>
  );
}

/**
 * Profile photo. Staff accounts have two: one for the customer side and one for the admin
 * console, so the badge in the top bar shows which side is active.
 */
function PhotoSection() {
  const { user } = useAuth();
  if (!user.isStaff) return <PhotoPicker kind="main" title="Profile photo" />;
  return (
    <>
      <PhotoPicker
        kind="customer"
        title="Customer photo"
        description="Shown while you use the customer side. JPG, PNG or WebP, up to 2 MB."
      />
      <PhotoPicker
        kind="main"
        title="Admin photo"
        description="Shown in the admin console. JPG, PNG or WebP, up to 2 MB."
      />
    </>
  );
}

function PhotoPicker({ kind, title, description = 'JPG, PNG or WebP, up to 2 MB.' }) {
  const { user, setUser } = useAuth();
  const toast = useToast();
  const input = useRef(null);
  const customer = kind === 'customer';
  const field = customer ? 'customerAvatarUrl' : 'avatarUrl';
  const url = `/account/avatar${customer ? '?kind=customer' : ''}`;
  const id = customer ? 'customer-avatar-file' : 'avatar-file';
  const upload = useSubmit(async (file) => {
    const r = await api(url, {
      method: 'PUT',
      body: { fileName: file.name, contentBase64: await readAsBase64(file) },
    });
    setUser({ ...user, [field]: r.avatarUrl });
    toast.success('Photo updated.');
  });
  const remove = useSubmit(async () => {
    await api(url, { method: 'DELETE' });
    setUser({ ...user, [field]: null });
    toast.success('Photo removed.');
  });
  return (
    <Section
      id={customer ? 'customer-photo' : 'photo'}
      icon={Camera}
      title={title}
      description={description}
    >
      <div className="flex flex-wrap items-center gap-5">
        <Avatar user={{ ...user, avatarUrl: user[field] }} className="h-20 w-20 text-2xl" />
        <div className="flex flex-wrap gap-3">
          <input
            ref={input}
            id={id}
            type="file"
            aria-label={`${title} file`}
            tabIndex={-1}
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) upload.run(f);
            }}
          />
          <Button
            size="sm"
            variant="secondary"
            loading={upload.pending}
            onClick={() => input.current?.click()}
          >
            {user[field] ? 'Change photo' : 'Upload photo'}
          </Button>
          {user[field] && (
            <Button
              size="sm"
              variant="ghost"
              leftIcon={Trash2}
              loading={remove.pending}
              onClick={() => remove.run()}
            >
              Remove
            </Button>
          )}
        </div>
      </div>
      {(upload.error || remove.error) && (
        <Callout tone="danger" className="mt-4">
          {(upload.error || remove.error).fields?.avatar || (upload.error || remove.error).message}
        </Callout>
      )}
    </Section>
  );
}

function DetailsSection({ data }) {
  const { setUser } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const u = data.user;
  const [form, setForm] = useState({
    firstName: u.firstName,
    lastName: u.lastName,
    address: data.profile.address || '',
    city: data.profile.city || '',
    state: data.profile.state || '',
  });
  const locked = u.kycTier >= 2;
  const save = useSubmit(async (e) => {
    e.preventDefault();
    const r = await api('/profile', { method: 'PATCH', body: form });
    setUser(r.user);
    qc.invalidateQueries({ queryKey: ['profile'] });
    toast.success('Profile saved.');
  });
  const field = (key) => ({
    value: form[key],
    onChange: (e) => {
      setForm({ ...form, [key]: e.target.value });
      save.clearField(key);
    },
    error: save.fields[key],
  });
  return (
    <Section id="details" icon={UserRound} title="Personal details">
      <form onSubmit={save.run} className="space-y-4" noValidate>
        {save.error && !Object.keys(save.fields).length && (
          <Callout tone="danger">{save.error.message}</Callout>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="First name"
            autoComplete="given-name"
            disabled={locked}
            {...field('firstName')}
          />
          <Input
            label="Last name"
            autoComplete="family-name"
            disabled={locked}
            {...field('lastName')}
          />
        </div>
        {locked && (
          <p className="text-sm text-muted">
            Your name was verified with your BVN/NIN, so it can only be changed by support.
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Email"
            value={u.email}
            disabled
            hint="Contact support to change your email."
          />
          <Input label="Phone number" value={u.phone} disabled />
        </div>
        <h3 className="flex items-center gap-2 pt-2 font-heading font-semibold">
          <MapPin className="h-4 w-4 text-primary" aria-hidden /> Address
        </h3>
        <Input label="Street address" autoComplete="street-address" {...field('address')} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="City" autoComplete="address-level2" {...field('city')} />
          <Input label="State" autoComplete="address-level1" {...field('state')} />
        </div>
        <Button type="submit" loading={save.pending}>
          Save changes
        </Button>
      </form>
    </Section>
  );
}

function DeletionSection() {
  const { user, setUser } = useAuth();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ password: '', reason: '' });
  const request = useSubmit(async () => {
    await api('/account/deletion', { method: 'POST', body: form });
    setUser({ ...user, deletionRequestedAt: new Date().toISOString() });
    setOpen(false);
    setForm({ password: '', reason: '' });
    toast.success('Request received. We’ll be in touch.');
  });
  const cancel = useSubmit(async () => {
    await api('/account/deletion', { method: 'DELETE' });
    setUser({ ...user, deletionRequestedAt: null });
    toast.success('Deletion request cancelled.');
  });
  return (
    <Section
      id="delete"
      icon={AlertTriangle}
      title="Delete account"
      description="Under the Nigeria Data Protection Act you can ask us to delete your account and personal data. We keep transaction records the law requires us to hold."
    >
      {user.deletionRequestedAt ? (
        <div className="space-y-3">
          <Callout tone="warning">
            You asked us to delete your account. Our team will contact you within 30 days to settle
            any wallet balance first.
          </Callout>
          <Button variant="secondary" loading={cancel.pending} onClick={() => cancel.run()}>
            Cancel deletion request
          </Button>
        </div>
      ) : (
        <Button variant="danger" onClick={() => setOpen(true)}>
          Request account deletion
        </Button>
      )}
      <Modal
        open={open}
        onClose={() => !request.pending && setOpen(false)}
        title="Delete your account?"
        description="We’ll review your request, refund any wallet balance to your bank, then delete your data."
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={request.pending}>
              Keep my account
            </Button>
            <Button variant="danger" loading={request.pending} onClick={() => request.run()}>
              Request deletion
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {request.error && !Object.keys(request.fields).length && (
            <Callout tone="danger">{request.error.message}</Callout>
          )}
          <Input
            label="Why are you leaving? (optional)"
            value={form.reason}
            onChange={(e) => setForm({ ...form, reason: e.target.value })}
          />
          <PasswordInput
            label="Your password"
            autoComplete="current-password"
            value={form.password}
            onChange={(e) => {
              setForm({ ...form, password: e.target.value });
              request.clearField('password');
            }}
            error={request.fields.password}
          />
        </div>
      </Modal>
    </Section>
  );
}

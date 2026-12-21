import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Trash2, Plus, Users } from 'lucide-react';
import {
  Card,
  Button,
  Input,
  Select,
  Callout,
  Modal,
  Skeleton,
  EmptyState,
  useToast,
} from '../../../components/ui/index.js';
import { api } from '../../../lib/api.js';
import { useCatalogue } from '../../../lib/purchases.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';

/** Saved phones, meters and smartcards, with nicknames. */
export default function Beneficiaries() {
  useDocumentMeta('Saved numbers | The Nine Energy');
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({
    queryKey: ['beneficiaries', 'all'],
    queryFn: ({ signal }) => api('/beneficiaries', { signal }),
  });
  const [edit, setEdit] = useState(null);
  const [adding, setAdding] = useState(false);
  const remove = useSubmit(async (b) => {
    await api(`/beneficiaries/${b.id}`, { method: 'DELETE' });
    qc.invalidateQueries({ queryKey: ['beneficiaries'] });
    toast.success('Removed.');
  });
  const items = q.data?.items || [];
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-3xl font-bold">Saved numbers</h1>
          <p className="mt-2 text-muted">Phones, meters and smartcards you buy for.</p>
        </div>
        <Button leftIcon={Plus} onClick={() => setAdding(true)}>
          Add
        </Button>
      </div>
      {q.isPending && <Skeleton className="h-48" />}
      {q.isError && <Callout tone="danger">We couldn’t load your saved numbers.</Callout>}
      {q.data && items.length === 0 && (
        <EmptyState
          icon={Users}
          title="Nothing saved yet"
          description="Tick “Save this number” when you buy, or add one here."
        />
      )}
      {items.length > 0 && (
        <Card padded={false}>
          <ul className="divide-y divide-line">
            {items.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-3 p-4 sm:px-5">
                <div className="min-w-0 flex-1">
                  <p className="font-heading font-semibold">{b.nickname || b.beneficiary}</p>
                  <p className="text-sm text-muted">
                    {b.serviceName} · <span className="tabular-nums">{b.beneficiary}</span>
                  </p>
                </div>
                <Button
                  as={Link}
                  size="sm"
                  variant="secondary"
                  to={`/app/buy/${b.category || ''}?service=${b.service}&beneficiary=${b.beneficiary}`}
                >
                  Buy
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  leftIcon={Pencil}
                  onClick={() => setEdit(b)}
                  aria-label={`Rename ${b.nickname || b.beneficiary}`}
                >
                  <span className="hidden sm:inline">Rename</span>
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  leftIcon={Trash2}
                  onClick={() => remove.run(b)}
                  aria-label={`Remove ${b.nickname || b.beneficiary}`}
                >
                  <span className="hidden sm:inline">Remove</span>
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {edit && <RenameModal b={edit} onClose={() => setEdit(null)} />}
      {adding && <AddModal onClose={() => setAdding(false)} />}
    </div>
  );
}

function RenameModal({ b, onClose }) {
  const qc = useQueryClient();
  const [nickname, setNickname] = useState(b.nickname || '');
  const save = useSubmit(async () => {
    await api(`/beneficiaries/${b.id}`, { method: 'PATCH', body: { nickname } });
    qc.invalidateQueries({ queryKey: ['beneficiaries'] });
    onClose();
  });
  return (
    <Modal
      open
      onClose={onClose}
      title="Rename"
      description={`${b.serviceName} · ${b.beneficiary}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={save.pending} onClick={() => save.run()}>
            Save
          </Button>
        </>
      }
    >
      <Input
        label="Nickname"
        value={nickname}
        maxLength={60}
        onChange={(e) => setNickname(e.target.value)}
        error={save.fields.nickname}
      />
    </Modal>
  );
}

function AddModal({ onClose }) {
  const qc = useQueryClient();
  const toast = useToast();
  const cat = useCatalogue();
  const services = (cat.data?.categories || []).flatMap((c) =>
    c.services.map((s) => ({ ...s, category: c.name })),
  );
  const [form, setForm] = useState({ service: '', beneficiary: '', nickname: '', variation: '' });
  const svc = services.find((s) => s.code === form.service);
  const meterTypes = svc?.verify === 'meter' ? svc.variations : null;
  const save = useSubmit(async () => {
    const r = await api('/beneficiaries', {
      method: 'POST',
      body: {
        ...form,
        variation: form.variation || undefined,
        nickname: form.nickname || undefined,
      },
    });
    qc.invalidateQueries({ queryKey: ['beneficiaries'] });
    toast.success(r.customerName ? `Saved: ${r.customerName}` : 'Saved.');
    onClose();
  });
  return (
    <Modal
      open
      onClose={onClose}
      title="Add a number"
      description="Meters and smartcards are checked with the biller."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={save.pending} onClick={() => save.run()} disabled={!form.service}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {save.error && !Object.keys(save.fields).length && (
          <Callout tone="danger">{save.error.message}</Callout>
        )}
        <Select
          label="Service"
          value={form.service}
          placeholder="Choose a service"
          onChange={(e) => setForm({ ...form, service: e.target.value, variation: '' })}
          options={services.map((s) => ({ value: s.code, label: `${s.category}: ${s.name}` }))}
        />
        {meterTypes?.length > 0 && (
          <Select
            label="Meter type"
            value={form.variation}
            placeholder="Choose"
            onChange={(e) => setForm({ ...form, variation: e.target.value })}
            options={meterTypes.map((v) => ({ value: v.code, label: v.name }))}
          />
        )}
        <Input
          label="Number"
          inputMode="numeric"
          value={form.beneficiary}
          onChange={(e) => {
            setForm({ ...form, beneficiary: e.target.value });
            save.clearField('beneficiary');
          }}
          error={save.fields.beneficiary}
        />
        <Input
          label="Nickname (optional)"
          value={form.nickname}
          maxLength={60}
          onChange={(e) => setForm({ ...form, nickname: e.target.value })}
        />
      </div>
    </Modal>
  );
}

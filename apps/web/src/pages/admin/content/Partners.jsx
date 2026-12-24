import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react';
import {
  Badge,
  Button,
  Callout,
  Card,
  EmptyState,
  Input,
  Modal,
  Skeleton,
  Toggle,
  useToast,
} from '../../../components/ui/index.js';
import { ActionModal } from '../../../components/admin/kit.jsx';
import { api } from '../../../lib/api.js';
import { readBase64 } from '../../../lib/readBase64.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';

const EMPTY = { name: '', url: '', isActive: true };

/** The logo on a white tile, as the app shows it. */
function LogoPreview({ src, name }) {
  return (
    <div className="flex h-14 w-28 shrink-0 items-center justify-center rounded-input border border-line bg-white">
      {src ? (
        <img src={src} alt={`${name || 'Partner'} logo`} className="max-h-10 max-w-24" />
      ) : (
        <span className="text-xs text-neutral-600">No logo</span>
      )}
    </div>
  );
}

function PartnerForm({ partner, onClose, onSaved }) {
  const [f, setF] = useState(EMPTY);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  useEffect(() => {
    if (!partner) return;
    setF(partner === 'new' ? EMPTY : { ...partner, url: partner.url || '' });
    setFile(null);
    setPreview(partner === 'new' ? null : partner.logo);
  }, [partner]);
  useEffect(() => {
    if (!file) return undefined;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const save = useSubmit(async () => {
    const body = { name: f.name, url: f.url, isActive: f.isActive };
    if (file) body.logo = await readBase64(file);
    const out =
      partner === 'new'
        ? await api('/admin/partners', { method: 'POST', body })
        : await api(`/admin/partners/${partner.id}`, { method: 'PUT', body });
    onSaved(out);
    onClose();
  });
  const err = save.fields;
  return (
    <Modal
      open={Boolean(partner)}
      onClose={() => !save.pending && onClose()}
      title={partner === 'new' ? 'Add a partner' : 'Edit partner'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.pending}>
            Cancel
          </Button>
          <Button loading={save.pending} onClick={() => save.run()}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {save.error && !Object.keys(err).length && (
          <Callout tone="danger">{save.error.message}</Callout>
        )}
        <Input
          label="Partner name"
          required
          maxLength={120}
          value={f.name}
          error={err.name}
          hint="Read out by screen readers; not shown under the logo."
          onChange={(e) => setF({ ...f, name: e.target.value })}
        />
        <div className="space-y-2">
          <label className="block text-[15px] font-medium" htmlFor="partner-logo">
            Logo{partner === 'new' && <span className="text-danger"> *</span>}
          </label>
          <LogoPreview src={preview} name={f.name} />
          <input
            id="partner-logo"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="block text-sm"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
          />
          <p className="text-sm text-muted">
            PNG with a transparent background works best, at least 300 pixels wide; up to 2 MB. The
            app shows each logo on a white tile, as here.
          </p>
          {err.logo && <p className="text-sm text-danger">{err.logo}</p>}
        </div>
        <Input
          label="Link (optional)"
          type="url"
          maxLength={500}
          value={f.url}
          error={err.url}
          placeholder="https://"
          hint="Opens when someone taps the logo."
          onChange={(e) => setF({ ...f, url: e.target.value })}
        />
        <div className="flex items-center justify-between gap-4">
          <p className="text-[15px] font-medium">Show in the app</p>
          <Toggle
            label="Show in the app"
            checked={f.isActive}
            onChange={(v) => setF({ ...f, isActive: v })}
          />
        </div>
      </div>
    </Modal>
  );
}

/** Admin › Content › Partners: the sliding strip of partner logos on the app's first screen. */
export default function Partners() {
  useDocumentMeta('Partners | Admin');
  const qc = useQueryClient();
  const toast = useToast();
  const key = ['admin', 'partners'];
  const q = useQuery({ queryKey: key, queryFn: () => api('/admin/partners') });
  const [editing, setEditing] = useState(null);
  const [action, setAction] = useState(null);
  const items = q.data?.items || [];
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const reorder = useSubmit(async (ids) => {
    qc.setQueryData(key, await api('/admin/partners-order', { method: 'PUT', body: { ids } }));
  });
  const move = (i, d) => {
    const ids = items.map((x) => x.id);
    [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
    reorder.run(ids);
  };
  const live = items.filter((x) => x.isActive).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-[15px] text-muted">
          {live} of {items.length} logos slide across the app’s welcome screen, in this order.
          Changes reach phones within a few minutes.
        </p>
        <Button leftIcon={Plus} onClick={() => setEditing('new')}>
          Add a partner
        </Button>
      </div>
      {q.isError && <Callout tone="danger">We couldn’t load the partners.</Callout>}
      {reorder.error && <Callout tone="danger">{reorder.error.message}</Callout>}
      {!q.data ? (
        <Skeleton className="h-64" />
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            title="No partners yet"
            description="Add a partner’s logo and it appears on the app’s welcome screen. With none, the strip is hidden."
          />
        </Card>
      ) : (
        <Card padded={false}>
          <ol className="divide-y divide-line" aria-label="Partners">
            {items.map((p, i) => (
              <li key={p.id} className="flex flex-wrap items-center gap-4 p-4 sm:flex-nowrap">
                <LogoPreview src={p.logo} name={p.name} />
                <div className="min-w-0 flex-1">
                  <p className="font-medium [overflow-wrap:anywhere]">{p.name}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
                    {p.isActive ? (
                      <Badge tone="success">Showing</Badge>
                    ) : (
                      <Badge tone="neutral">Hidden</Badge>
                    )}
                    {p.url && <span className="[overflow-wrap:anywhere]">{p.url}</span>}
                  </div>
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Move ${p.name} up`}
                    disabled={i === 0 || reorder.pending}
                    onClick={() => move(i, -1)}
                  >
                    <ArrowUp className="h-4 w-4" aria-hidden />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Move ${p.name} down`}
                    disabled={i === items.length - 1 || reorder.pending}
                    onClick={() => move(i, 1)}
                  >
                    <ArrowDown className="h-4 w-4" aria-hidden />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Edit ${p.name}`}
                    onClick={() => setEditing(p)}
                  >
                    <Pencil className="h-4 w-4" aria-hidden />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Delete ${p.name}`}
                    onClick={() =>
                      setAction({
                        title: 'Delete this partner?',
                        body: `${p.name}. The logo leaves the app within a few minutes.`,
                        cta: 'Delete',
                        tone: 'danger',
                        run: () => api(`/admin/partners/${p.id}`, { method: 'DELETE' }),
                      })
                    }
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </Button>
                </div>
              </li>
            ))}
          </ol>
        </Card>
      )}
      <PartnerForm
        partner={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          refresh();
          toast.success('Partner saved');
        }}
      />
      <ActionModal
        action={action}
        onClose={() => setAction(null)}
        onDone={() => {
          refresh();
          toast.success('Partner deleted');
        }}
      />
    </div>
  );
}

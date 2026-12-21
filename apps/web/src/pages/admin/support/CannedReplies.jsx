import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Trash2, Plus } from 'lucide-react';
import { Button, Input, Modal, Callout, Skeleton, useToast } from '../../../components/ui/index.js';
import { TextArea } from '../../../components/admin/kit.jsx';
import { api } from '../../../lib/api.js';
import { useSubmit } from '../../../lib/useSubmit.js';

export const useCanned = (enabled = true) =>
  useQuery({
    queryKey: ['admin', 'canned-replies'],
    queryFn: () => api('/admin/canned-replies'),
    enabled,
  });

/** Manage saved replies the team can drop into a ticket. */
export default function CannedReplies({ open, onClose }) {
  const qc = useQueryClient();
  const toast = useToast();
  const list = useCanned(open);
  const [editing, setEditing] = useState(null); // null | 'new' | reply
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [confirm, setConfirm] = useState(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin', 'canned-replies'] });
  const edit = (c) => {
    setEditing(c);
    setTitle(c === 'new' ? '' : c.title);
    setBody(c === 'new' ? '' : c.body);
  };
  const save = useSubmit(async () => {
    const payload = { title: title.trim(), body: body.trim() };
    if (editing === 'new') await api('/admin/canned-replies', { method: 'POST', body: payload });
    else await api(`/admin/canned-replies/${editing.id}`, { method: 'PATCH', body: payload });
    toast.success('Reply saved');
    setEditing(null);
    refresh();
  });
  const remove = useSubmit(async () => {
    await api(`/admin/canned-replies/${confirm.id}`, { method: 'DELETE' });
    toast.success('Reply deleted');
    setConfirm(null);
    refresh();
  });
  const items = list.data?.items || [];
  return (
    <Modal
      open={open}
      onClose={() => {
        setEditing(null);
        setConfirm(null);
        onClose();
      }}
      title="Canned replies"
      description="Saved answers the whole support team can insert and edit before sending."
      size="lg"
    >
      {editing ? (
        <div className="space-y-4">
          {save.error && !Object.keys(save.fields).length && (
            <Callout tone="danger">{save.error.message}</Callout>
          )}
          <Input
            label="Title"
            required
            maxLength={80}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            error={save.fields.title}
          />
          <TextArea
            label="Reply"
            required
            rows={6}
            maxLength={5000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            error={save.fields.body}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditing(null)} disabled={save.pending}>
              Back
            </Button>
            <Button
              onClick={() => save.run()}
              loading={save.pending}
              disabled={title.trim().length < 2 || body.trim().length < 2}
            >
              Save reply
            </Button>
          </div>
        </div>
      ) : confirm ? (
        <div className="space-y-4">
          <p className="text-[15px]">
            Delete “{confirm.title}”? Replies already sent with it don’t change.
          </p>
          {remove.error && <Callout tone="danger">{remove.error.message}</Callout>}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirm(null)}>
              Keep it
            </Button>
            <Button variant="danger" onClick={() => remove.run()} loading={remove.pending}>
              Delete
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {list.isError && <Callout tone="danger">{list.error.message}</Callout>}
          {list.isLoading ? (
            <Skeleton className="h-40" />
          ) : items.length ? (
            <ul className="divide-y divide-line rounded-xl border border-line">
              {items.map((c) => (
                <li key={c.id} className="flex items-start gap-3 p-3">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{c.title}</span>
                    <span className="line-clamp-2 block text-sm text-muted">{c.body}</span>
                  </span>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Edit ${c.title}`}
                    onClick={() => edit(c)}
                  >
                    <Pencil className="h-4 w-4" aria-hidden />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Delete ${c.title}`}
                    onClick={() => setConfirm(c)}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[15px] text-muted">No saved replies yet.</p>
          )}
          <Button leftIcon={Plus} onClick={() => edit('new')}>
            New reply
          </Button>
        </div>
      )}
    </Modal>
  );
}

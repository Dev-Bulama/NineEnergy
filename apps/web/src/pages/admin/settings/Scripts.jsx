import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Code2, MessageCircle, Pencil, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import {
  Badge,
  Button,
  Callout,
  Card,
  Input,
  Modal,
  Select,
  Skeleton,
  Toggle,
  useToast,
} from '../../../components/ui/index.js';
import { ActionModal, TextArea } from '../../../components/admin/kit.jsx';
import { api } from '../../../lib/api.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { formatLagos } from '../../../lib/wallet.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';

/** UTF-8 safe base64; see the API's scriptInput for why the snippet is encoded. */
const toBase64 = (text) => {
  let bin = '';
  for (const b of new TextEncoder().encode(text)) bin += String.fromCharCode(b);
  return btoa(bin);
};

const KINDS = [
  { value: 'chatbot', label: 'Chatbot / live chat' },
  { value: 'analytics', label: 'Analytics or pixel' },
  { value: 'other', label: 'Other' },
];
const KIND_LABEL = Object.fromEntries(KINDS.map((k) => [k.value, k.label]));
const SURFACES = [
  { key: 'public', label: 'Public website', hint: 'Home, services, FAQs, contact…' },
  { key: 'app', label: 'Customer dashboard', hint: 'Signed-in pages under /app' },
  { key: 'admin', label: 'Admin panel', hint: 'Staff pages. Off unless you need it.' },
];
const MOBILE = {
  key: 'mobile',
  label: 'Mobile app chat page',
  hint: 'Opened from the app’s chat button',
};
const EMPTY = {
  name: '',
  kind: 'chatbot',
  code: '',
  position: 'body',
  surfaces: { public: true, app: true, admin: false, mobile: true },
  cspDomains: '',
  enabled: true,
};

const QK = ['admin', 'scripts'];

function ScriptForm({ script, onClose, onSaved }) {
  const [f, setF] = useState(EMPTY);
  useEffect(() => {
    if (script === 'new') setF(EMPTY);
    else if (script) setF({ ...script, cspDomains: script.cspDomains.join('\n') });
  }, [script]);
  const save = useSubmit(async () => {
    const body = {
      name: f.name,
      kind: f.kind,
      codeBase64: toBase64(f.code),
      position: f.position,
      surfaces: f.surfaces,
      cspDomains: f.cspDomains
        .split(/[\s,]+/)
        .map((d) => d.trim())
        .filter(Boolean),
      enabled: f.enabled,
    };
    const out =
      script === 'new'
        ? await api('/admin/scripts', { method: 'POST', body })
        : await api(`/admin/scripts/${script.id}`, { method: 'PUT', body });
    onSaved(out);
    onClose();
  });
  const err = save.fields;
  const surfaces = f.kind === 'chatbot' ? [...SURFACES, MOBILE] : SURFACES;
  const setSurface = (k, v) => setF({ ...f, surfaces: { ...f.surfaces, [k]: v } });
  return (
    <Modal
      open={Boolean(script)}
      onClose={() => !save.pending && onClose()}
      title={script === 'new' ? 'Add a script' : 'Edit script'}
      description="Paste the snippet exactly as the provider gives it, including its <script> tags."
      size="lg"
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
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Name"
            required
            maxLength={80}
            placeholder="Tawk.to chat"
            value={f.name}
            error={err.name}
            onChange={(e) => setF({ ...f, name: e.target.value })}
          />
          <Select
            label="Type"
            value={f.kind}
            options={KINDS}
            onChange={(e) => setF({ ...f, kind: e.target.value })}
          />
        </div>
        <TextArea
          label="Script"
          required
          rows={8}
          spellCheck={false}
          autoComplete="off"
          inputClassName="font-mono text-sm"
          placeholder={'<script>\n  …\n</script>'}
          value={f.code}
          error={err.code}
          hint="Inline code is allowed by its fingerprint, so after any edit only the saved version runs."
          onChange={(e) => setF({ ...f, code: e.target.value })}
        />
        <Select
          label="Where in the page"
          value={f.position}
          options={[
            { value: 'head', label: 'Header (<head>): Google Analytics, Tag Manager, Meta Pixel' },
            { value: 'body', label: 'End of the page (before </body>): chat widgets, most others' },
          ]}
          onChange={(e) => setF({ ...f, position: e.target.value })}
        />
        <fieldset className="space-y-1">
          <legend className="mb-2 text-[15px] font-medium">Show on</legend>
          {surfaces.map((s) => (
            <div
              key={s.key}
              className="flex items-center justify-between gap-4 rounded-xl border border-line px-4 py-3"
            >
              <div>
                <p className="text-[15px]">{s.label}</p>
                <p className="text-sm text-muted">{s.hint}</p>
              </div>
              <Toggle
                label={s.label}
                checked={Boolean(f.surfaces[s.key])}
                onChange={(v) => setSurface(s.key, v)}
              />
            </div>
          ))}
        </fieldset>
        <TextArea
          label="Allowed domains (optional)"
          rows={3}
          spellCheck={false}
          autoComplete="off"
          inputClassName="font-mono text-sm"
          placeholder={'https://va.tawk.to\nwss://*.tawk.to'}
          value={f.cspDomains}
          error={err.cspDomains}
          hint="One per line. Files the snippet loads directly are allowed automatically; add the other addresses it connects to (see “Blocked recently” below)."
          onChange={(e) => setF({ ...f, cspDomains: e.target.value })}
        />
        <div className="flex items-center justify-between gap-4">
          <p className="text-[15px] font-medium">Switched on</p>
          <Toggle
            label="Switched on"
            checked={f.enabled}
            onChange={(v) => setF({ ...f, enabled: v })}
          />
        </div>
      </div>
    </Modal>
  );
}

function ChatCard({ chat }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [url, setUrl] = useState(chat.url || '');
  const save = useSubmit(async () => {
    await api('/admin/scripts/chat', { method: 'PUT', body: { url: url.trim() || null } });
    await qc.invalidateQueries({ queryKey: QK });
    toast.success('Chat page saved');
  });
  return (
    <Card as="section" aria-labelledby="chat-heading" className="space-y-4">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary/15 text-primary">
          <MessageCircle className="h-5 w-5" aria-hidden />
        </span>
        <div>
          <h2 id="chat-heading" className="font-heading text-lg font-semibold">
            Chat in the mobile app
          </h2>
          <p className="text-[15px] text-muted">
            The app’s chat button opens a chat page. Use your own page’s address, or leave it blank
            to use our hosted page with the chatbot below (switch on “Mobile app chat page”).
          </p>
        </div>
      </div>
      <form
        className="flex flex-col gap-3 sm:flex-row sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          save.run();
        }}
      >
        <Input
          className="flex-1"
          label="Chat page address (optional)"
          type="url"
          inputMode="url"
          placeholder="https://chat.example.com"
          value={url}
          error={save.fields.url || (save.error && !save.fields.url ? save.error.message : null)}
          onChange={(e) => setUrl(e.target.value)}
        />
        <Button type="submit" variant="secondary" loading={save.pending}>
          Save
        </Button>
      </form>
      <p className="text-sm text-muted">
        The app opens:{' '}
        {chat.appUrl ? (
          <a href={chat.appUrl} target="_blank" rel="noreferrer" className="text-primary underline">
            {chat.appUrl}
          </a>
        ) : (
          'nothing yet (the chat button goes to Support instead)'
        )}
      </p>
    </Card>
  );
}

function ScriptRow({ s, onEdit, onDelete }) {
  const qc = useQueryClient();
  const toast = useToast();
  const toggle = useSubmit(async (enabled) => {
    await api(`/admin/scripts/${s.id}/enabled`, { method: 'POST', body: { enabled } });
    await qc.invalidateQueries({ queryKey: QK });
    toast.success(enabled ? `${s.name} is on` : `${s.name} is off`);
  });
  const where = [...SURFACES, MOBILE].filter((x) => s.surfaces[x.key]).map((x) => x.label);
  return (
    <li className="flex flex-wrap items-start gap-3 p-4 sm:flex-nowrap">
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-medium">{s.name}</p>
          <Badge tone="info">{KIND_LABEL[s.kind]}</Badge>
          <Badge tone={s.enabled ? 'success' : 'neutral'}>{s.enabled ? 'On' : 'Off'}</Badge>
        </div>
        <p className="text-sm text-muted">
          {where.length ? where.join(' · ') : 'Not shown anywhere'} ·{' '}
          {s.position === 'head' ? 'Header' : 'End of page'}
        </p>
        <p className="text-sm text-muted">
          {s.detected.inline ? `${s.detected.inline} inline · ` : ''}
          {s.detected.sources.length
            ? `Loads from ${s.detected.sources.join(', ')}`
            : 'No external files'}
          {s.cspDomains.length ? ` · Also allowed: ${s.cspDomains.join(', ')}` : ''}
        </p>
        <p className="text-xs text-muted">
          Updated {formatLagos(s.updatedAt)}
          {s.updatedBy ? ` by ${s.updatedBy}` : ''}
        </p>
        {toggle.error && <Callout tone="danger">{toggle.error.message}</Callout>}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Toggle
          label={`${s.name} switched on`}
          checked={s.enabled}
          disabled={toggle.pending}
          onChange={(v) => toggle.run(v)}
        />
        <Button size="icon" variant="ghost" aria-label={`Edit ${s.name}`} onClick={() => onEdit(s)}>
          <Pencil className="h-4 w-4" aria-hidden />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          aria-label={`Delete ${s.name}`}
          onClick={() => onDelete(s)}
        >
          <Trash2 className="h-4 w-4" aria-hidden />
        </Button>
      </div>
    </li>
  );
}

/** Addresses that can be allowed with one click (https/wss origins, not "inline" etc.). */
const allowable = (blocked) => /^(https|wss):\/\/[^/]+$/.test(blocked);

function AllowModal({ address, scripts, onClose, onDone }) {
  const [id, setId] = useState('');
  useEffect(() => {
    if (address)
      setId((scripts.find((s) => s.kind === 'chatbot' && s.enabled) || scripts[0])?.id || '');
  }, [address, scripts]);
  const allow = useSubmit(async () => {
    const out = await api(`/admin/scripts/${id}/allow`, { method: 'POST', body: { address } });
    onDone(out);
    onClose();
  });
  return (
    <Modal
      open={Boolean(address)}
      onClose={() => !allow.pending && onClose()}
      title="Allow this address?"
      description="The script you choose may then load from or connect to it, on the pages it runs on."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={allow.pending}>
            Cancel
          </Button>
          <Button loading={allow.pending} disabled={!id} onClick={() => allow.run()}>
            Allow
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {allow.error && <Callout tone="danger">{allow.error.message}</Callout>}
        <p className="break-all rounded-input bg-surface-2 px-3 py-2 font-mono text-sm">
          {address}
        </p>
        <Select
          label="For which script"
          options={scripts.map((s) => ({ value: s.id, label: s.name }))}
          value={id}
          onChange={(e) => setId(e.target.value)}
        />
        <p className="text-sm text-muted">Only allow addresses that belong to that provider.</p>
      </div>
    </Modal>
  );
}

function Blocked({ reports, scripts, onAllow, onClear }) {
  return (
    <Card as="section" aria-labelledby="blocked-heading" className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-warning/15 text-warning">
            <ShieldAlert className="h-5 w-5" aria-hidden />
          </span>
          <div>
            <h2 id="blocked-heading" className="font-heading text-lg font-semibold">
              Blocked recently
            </h2>
            <p className="text-[15px] text-muted">
              What visitors’ browsers refused to load in the last 30 days. If a script you added
              doesn’t work, press Allow next to its provider’s addresses. “inline” or “eval” means
              the script tried to run code the security policy doesn’t allow: ask the provider for a
              version without it.
            </p>
          </div>
        </div>
        {reports.length > 0 && (
          <Button size="sm" variant="secondary" onClick={onClear}>
            Clear
          </Button>
        )}
      </div>
      {reports.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-left text-sm">
            <thead className="text-muted">
              <tr>
                <th scope="col" className="py-2 pr-4 font-medium">
                  Address
                </th>
                <th scope="col" className="py-2 pr-4 font-medium">
                  Kind
                </th>
                <th scope="col" className="py-2 pr-4 font-medium">
                  Page
                </th>
                <th scope="col" className="py-2 pr-4 text-right font-medium">
                  Times
                </th>
                <th scope="col" className="py-2 pr-4 font-medium">
                  Last seen
                </th>
                <th scope="col" className="py-2 font-medium">
                  <span className="sr-only">Action</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {reports.map((r) => (
                <tr key={`${r.directive} ${r.blocked}`}>
                  <td className="py-2 pr-4 font-mono">{r.blocked}</td>
                  <td className="py-2 pr-4">{r.directive}</td>
                  <td className="py-2 pr-4">{r.page}</td>
                  <td className="py-2 pr-4 text-right tabular-nums">{r.count}</td>
                  <td className="py-2 pr-4">{formatLagos(r.lastSeen)}</td>
                  <td className="py-2 text-right">
                    {allowable(r.blocked) && scripts.length > 0 && (
                      <Button
                        size="sm"
                        variant="secondary"
                        aria-label={`Allow ${r.blocked}`}
                        onClick={() => onAllow(r.blocked)}
                      >
                        Allow
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-[15px] text-muted">Nothing blocked.</p>
      )}
    </Card>
  );
}

/** Admin › Settings › Chatbot & scripts (Super Admin only). */
export default function Scripts() {
  useDocumentMeta('Chatbot & scripts | Admin');
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: QK, queryFn: () => api('/admin/scripts') });
  const [editing, setEditing] = useState(null);
  const [action, setAction] = useState(null);
  const [allowing, setAllowing] = useState(null);
  const refresh = () => qc.invalidateQueries({ queryKey: QK });
  const d = q.data;

  if (q.isError) return <Callout tone="danger">We couldn’t load the scripts.</Callout>;
  if (!d) return <Skeleton className="h-96" />;

  return (
    <div className="space-y-5">
      <Callout tone="warning" title="Only add scripts from providers you trust">
        <span>
          A script can read and change everything on the pages it runs on. Only Super Admins can see
          this page, and every change is recorded in the audit log. For safety, scripts never load
          on:
        </span>
        <ul className="mt-2 list-disc space-y-0.5 pl-5">
          {d.scriptFreePages.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      </Callout>

      <ChatCard key={d.chat.url || ''} chat={d.chat} />

      <section aria-labelledby="scripts-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="scripts-heading" className="font-heading text-lg font-semibold">
              Scripts
            </h2>
            <p className="text-[15px] text-muted">
              Chat widgets (Tawk.to, Crisp, Tidio, Intercom, WhatsApp buttons), Google Analytics,
              Tag Manager, Meta Pixel and similar. Changes show on the next page load.
            </p>
            <p className="mt-1 text-[15px] text-muted">
              Customers can buy inside a chat widget?{' '}
              <Link to="/admin/chat-orders" className="font-medium text-primary hover:underline">
                Record those orders in Chat orders
              </Link>
              .
            </p>
          </div>
          <Button
            leftIcon={Plus}
            disabled={d.items.length >= d.maxScripts}
            onClick={() => setEditing('new')}
          >
            Add a script
          </Button>
        </div>
        {d.items.length ? (
          <Card padded={false}>
            <ul className="divide-y divide-line" aria-label="Scripts">
              {d.items.map((s) => (
                <ScriptRow
                  key={s.id}
                  s={s}
                  onEdit={setEditing}
                  onDelete={(x) =>
                    setAction({
                      title: `Delete ${x.name}?`,
                      body: 'It stops loading at once. This can’t be undone.',
                      cta: 'Delete',
                      tone: 'danger',
                      run: () => api(`/admin/scripts/${x.id}`, { method: 'DELETE' }),
                    })
                  }
                />
              ))}
            </ul>
          </Card>
        ) : (
          <Card className="flex flex-col items-center gap-3 py-10 text-center">
            <Code2 className="h-8 w-8 text-muted" aria-hidden />
            <p className="text-[15px] text-muted">No scripts yet.</p>
          </Card>
        )}
      </section>

      <Blocked
        reports={d.reports}
        scripts={d.items}
        onAllow={setAllowing}
        onClear={() =>
          setAction({
            title: 'Clear the blocked list?',
            body: 'New blocks will show up again as visitors browse.',
            cta: 'Clear',
            run: () => api('/admin/csp-reports', { method: 'DELETE' }),
          })
        }
      />

      <AllowModal
        address={allowing}
        scripts={d.items}
        onClose={() => setAllowing(null)}
        onDone={(out) => {
          refresh();
          toast.success(`Allowed for ${out.name}. It takes effect on the next page load.`);
        }}
      />
      <ScriptForm
        script={editing}
        onClose={() => setEditing(null)}
        onSaved={(out) => {
          refresh();
          toast.success(`${out.name} saved`);
        }}
      />
      <ActionModal
        action={action}
        onClose={() => setAction(null)}
        onDone={(_out, a) => {
          refresh();
          toast.success(a.cta === 'Delete' ? 'Script deleted' : 'List cleared');
        }}
      />
    </div>
  );
}

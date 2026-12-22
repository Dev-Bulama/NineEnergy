import { useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Headphones,
  Paperclip,
  Plus,
  X,
  FileText,
  MessageSquare,
  Phone,
  Mail,
} from 'lucide-react';
import {
  Card,
  Button,
  Input,
  Select,
  Callout,
  Badge,
  Skeleton,
  EmptyState,
  useToast,
} from '../../components/ui/index.js';
import { api, API_BASE } from '../../lib/api.js';
import { useBootstrap } from '../../lib/queries.js';
import { useSubmit } from '../../lib/useSubmit.js';
import { readAsBase64, formatBytes } from '../../lib/files.js';
import { formatLagos } from '../../lib/wallet.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';
import { cn } from '../../lib/cn.js';

const MAX_FILES = 3;
const MAX_BYTES = 5_000_000;
const ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf';

export const TICKET_STATUS = {
  open: ['Open', 'info'],
  awaiting_support: ['Waiting for us', 'warning'],
  awaiting_customer: ['Reply needed', 'primary'],
  resolved: ['Resolved', 'success'],
  closed: ['Closed', 'neutral'],
};
export const TICKET_CATEGORIES = [
  { value: 'transaction', label: 'A purchase or transaction' },
  { value: 'wallet', label: 'Wallet or funding' },
  { value: 'account', label: 'My account' },
  { value: 'kyc', label: 'Verification (KYC)' },
  { value: 'other', label: 'Something else' },
];

function TicketStatus({ status }) {
  const [label, tone] = TICKET_STATUS[status] || [status, 'neutral'];
  return <Badge tone={tone}>{label}</Badge>;
}

/** The customer's tickets, newest activity first. */
export default function Support() {
  useDocumentMeta('Support | The Nine Energy');
  const q = useQuery({
    queryKey: ['tickets'],
    queryFn: ({ signal }) => api('/support/tickets', { signal }),
  });
  const items = q.data?.items || [];
  const contact = useBootstrap().data?.site?.contact || {};
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-3xl font-bold">Support</h1>
          <p className="mt-1 text-muted">Questions about a purchase, your wallet or account.</p>
        </div>
        <Button as={Link} to="/app/support/new" leftIcon={Plus}>
          New ticket
        </Button>
      </div>

      {q.isPending ? (
        <Skeleton className="h-48" />
      ) : q.isError ? (
        <Callout tone="danger">We couldn’t load your tickets. Refresh to try again.</Callout>
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            icon={Headphones}
            title="No tickets yet"
            description="If something isn’t right, open a ticket and we’ll reply here and by email."
            action={
              <Button as={Link} to="/app/support/new" leftIcon={Plus}>
                Open a ticket
              </Button>
            }
          />
        </Card>
      ) : (
        <Card className="p-0 sm:p-0">
          <ul className="divide-y divide-line" aria-label="Tickets">
            {items.map((t) => (
              <li key={t.reference}>
                <Link
                  to={`/app/support/${t.reference}`}
                  className="flex flex-col gap-1 px-5 py-4 hover:bg-white/5 sm:flex-row sm:items-center sm:gap-4"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-heading font-semibold">{t.subject}</p>
                    <p className="text-sm text-muted">
                      {t.reference} · Updated {formatLagos(t.lastMessageAt)}
                    </p>
                  </div>
                  <TicketStatus status={t.status} />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card className="grid gap-4 sm:grid-cols-3">
        {[
          [MessageSquare, 'Tickets', 'Fastest for purchase issues'],
          contact.email && [Mail, 'Email', contact.email],
          contact.phone && [
            Phone,
            'Phone',
            [contact.phone, contact.hours].filter(Boolean).join(' · '),
          ],
        ]
          .filter(Boolean)
          .map(([Icon, title, text]) => (
            <div key={title} className="flex items-start gap-3">
              <Icon className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
              <div className="min-w-0">
                <p className="font-heading font-semibold">{title}</p>
                <p className="break-words text-sm text-muted">{text}</p>
              </div>
            </div>
          ))}
      </Card>
    </div>
  );
}

function useAttachments() {
  const [files, setFiles] = useState([]);
  const [error, setError] = useState(null);
  const add = (list) => {
    setError(null);
    const next = [...files];
    for (const f of list) {
      if (next.length >= MAX_FILES) {
        setError(`Attach up to ${MAX_FILES} files.`);
        break;
      }
      if (!ACCEPT.split(',').includes(f.type)) {
        setError('Use a JPG, PNG, WebP or PDF.');
        continue;
      }
      if (f.size > MAX_BYTES) {
        setError(`${f.name} is over 5 MB.`);
        continue;
      }
      next.push(f);
    }
    setFiles(next);
  };
  const remove = (i) => setFiles(files.filter((_, j) => j !== i));
  const encode = () =>
    Promise.all(
      files.map(async (f) => ({ fileName: f.name, contentBase64: await readAsBase64(f) })),
    );
  return { files, error, add, remove, encode, reset: () => setFiles([]) };
}

function AttachmentPicker({ att, serverError }) {
  const ref = useRef(null);
  return (
    <div className="space-y-2">
      <input
        ref={ref}
        type="file"
        accept={ACCEPT}
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          att.add([...e.target.files]);
          e.target.value = '';
        }}
        data-testid="attachment-input"
      />
      {att.files.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Attachments">
          {att.files.map((f, i) => (
            <li
              key={`${f.name}-${i}`}
              className="flex items-center gap-2 rounded-full border border-line bg-surface-2 py-1 pl-3 pr-1 text-sm"
            >
              <FileText className="h-4 w-4 text-muted" aria-hidden />
              <span className="max-w-[10rem] truncate">{f.name}</span>
              <span className="text-muted">{formatBytes(f.size)}</span>
              <button
                type="button"
                onClick={() => att.remove(i)}
                className="rounded-full p-1 hover:bg-white/10"
                aria-label={`Remove ${f.name}`}
              >
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      {att.files.length < MAX_FILES && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          leftIcon={Paperclip}
          onClick={() => ref.current?.click()}
        >
          Attach screenshot or PDF
        </Button>
      )}
      {(att.error || serverError) && (
        <p role="alert" className="text-sm text-danger">
          {att.error || serverError}
        </p>
      )}
    </div>
  );
}

export function NewTicket() {
  useDocumentMeta('New ticket | The Nine Energy');
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const txn = params.get('transaction') || '';
  const [form, setForm] = useState({
    category: txn ? 'transaction' : '',
    subject: txn ? `Problem with transaction ${txn}` : '',
    transactionReference: txn,
    message: '',
  });
  const att = useAttachments();
  const set = (k) => (e) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    submit.clearField(k);
  };
  const submit = useSubmit(async () => {
    const r = await api('/support/tickets', {
      method: 'POST',
      body: {
        ...form,
        transactionReference: form.transactionReference.trim() || undefined,
        attachments: att.files.length ? await att.encode() : undefined,
      },
    });
    qc.invalidateQueries({ queryKey: ['tickets'] });
    navigate(`/app/support/${r.ticket.reference}`, { replace: true });
    return r;
  });
  const formError =
    submit.error && !Object.keys(submit.fields).length ? submit.error.message : null;
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center gap-3">
        <Link
          to="/app/support"
          className="rounded-full p-2 text-muted hover:bg-white/10 hover:text-white"
          aria-label="Back to support"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden />
        </Link>
        <h1 className="font-heading text-3xl font-bold">New ticket</h1>
      </div>
      <Card
        as="form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit.run();
        }}
        className="space-y-5"
      >
        {formError && <Callout tone="danger">{formError}</Callout>}
        <Select
          label="What’s it about?"
          required
          placeholder="Choose a topic"
          value={form.category}
          onChange={set('category')}
          options={TICKET_CATEGORIES}
          error={submit.fields.category}
        />
        {form.category === 'transaction' && (
          <Input
            label="Transaction reference"
            hint="On your receipt. Optional, but it helps us find it fast."
            value={form.transactionReference}
            onChange={set('transactionReference')}
            error={submit.fields.transactionReference}
          />
        )}
        <Input
          label="Subject"
          required
          maxLength={150}
          value={form.subject}
          onChange={set('subject')}
          error={submit.fields.subject}
        />
        <TextArea
          label="Message"
          required
          rows={6}
          maxLength={5000}
          value={form.message}
          onChange={set('message')}
          error={submit.fields.message}
          placeholder="Tell us what happened. Never share your password or PIN."
        />
        <AttachmentPicker att={att} serverError={submit.fields.attachments} />
        <Button type="submit" className="w-full sm:w-auto" loading={submit.pending}>
          Send ticket
        </Button>
      </Card>
    </div>
  );
}

function TextArea({ label, error, required, className, ...rest }) {
  const id = `ta-${label.replace(/\W+/g, '-').toLowerCase()}`;
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <label htmlFor={id} className="font-heading text-[15px] font-medium">
        {label}
        {required && (
          <span className="ml-1 text-flame" aria-hidden>
            *
          </span>
        )}
      </label>
      <textarea
        id={id}
        required={required}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={cn(
          'w-full rounded-xl border bg-surface-2 px-4 py-3 text-base text-white md:text-[15px] placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-primary/60',
          error ? 'border-danger' : 'border-line',
        )}
        {...rest}
      />
      {error && (
        <p id={`${id}-error`} role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export function TicketThread() {
  const { reference } = useParams();
  useDocumentMeta(`Ticket ${reference} | The Nine Energy`);
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({
    queryKey: ['tickets', reference],
    queryFn: ({ signal }) => api(`/support/tickets/${reference}`, { signal }),
    refetchInterval: 30_000,
  });
  const [message, setMessage] = useState('');
  const att = useAttachments();
  const reply = useSubmit(async () => {
    const r = await api(`/support/tickets/${reference}/messages`, {
      method: 'POST',
      body: {
        message,
        attachments: att.files.length ? await att.encode() : undefined,
      },
    });
    qc.setQueryData(['tickets', reference], r);
    qc.invalidateQueries({ queryKey: ['tickets'], exact: true });
    setMessage('');
    att.reset();
    return r;
  });
  const close = useSubmit(async () => {
    const r = await api(`/support/tickets/${reference}/close`, { method: 'POST' });
    qc.setQueryData(['tickets', reference], r);
    qc.invalidateQueries({ queryKey: ['tickets'], exact: true });
    toast.success('Ticket closed.');
  });

  if (q.isPending) return <Skeleton className="mx-auto h-96 max-w-3xl" />;
  if (q.isError)
    return (
      <EmptyState
        title="Ticket not found"
        description={q.error.message}
        action={
          <Button as={Link} to="/app/support" variant="secondary">
            Back to support
          </Button>
        }
      />
    );
  const t = q.data.ticket;
  const closed = t.status === 'closed';
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-start gap-3">
        <Link
          to="/app/support"
          className="mt-1 rounded-full p-2 text-muted hover:bg-white/10 hover:text-white"
          aria-label="Back to support"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="break-words font-heading text-2xl font-bold sm:text-3xl">{t.subject}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted">
            <TicketStatus status={t.status} />
            <span>{t.reference}</span>
            {t.transactionReference && (
              <Link
                to={`/app/transactions/${t.transactionReference}`}
                className="text-primary hover:underline"
              >
                Transaction {t.transactionReference}
              </Link>
            )}
          </div>
        </div>
      </div>

      <ol className="space-y-4" aria-label="Messages">
        {t.messages.map((m) => (
          <li key={m.id} className={cn('flex', m.fromStaff ? 'justify-start' : 'justify-end')}>
            <div
              className={cn(
                'max-w-[85%] space-y-2 rounded-2xl px-4 py-3',
                m.fromStaff
                  ? 'rounded-tl-sm border border-line bg-surface-2'
                  : 'rounded-tr-sm bg-primary/15 ring-1 ring-inset ring-primary/30',
              )}
            >
              <p className="text-xs text-muted">
                <span className="font-semibold text-white">{m.fromStaff ? m.author : 'You'}</span> ·{' '}
                {formatLagos(m.createdAt)}
              </p>
              <p className="whitespace-pre-wrap break-words text-[15px]">{m.body}</p>
              {m.attachments.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                  {m.attachments.map((a) => (
                    <li key={a.id}>
                      <a
                        href={`${API_BASE}/uploads/${a.id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1 text-sm hover:border-primary"
                      >
                        <FileText className="h-4 w-4" aria-hidden />
                        <span className="max-w-[10rem] truncate">{a.name || 'Attachment'}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </li>
        ))}
      </ol>

      {closed ? (
        <Callout tone="info">
          This ticket is closed. Still need help?{' '}
          <Link to="/app/support/new" className="font-semibold text-primary hover:underline">
            Open a new one
          </Link>
          .
        </Callout>
      ) : (
        <Card
          as="form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (message.trim()) reply.run();
          }}
          className="space-y-4"
        >
          {reply.error && !reply.fields.message && !reply.fields.attachments && (
            <Callout tone="danger">{reply.error.message}</Callout>
          )}
          <TextArea
            label="Reply"
            rows={4}
            maxLength={5000}
            value={message}
            onChange={(e) => {
              setMessage(e.target.value);
              reply.clearField('message');
            }}
            error={reply.fields.message}
          />
          <AttachmentPicker att={att} serverError={reply.fields.attachments} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              loading={close.pending}
              onClick={() => close.run()}
            >
              Close ticket
            </Button>
            <Button type="submit" loading={reply.pending} disabled={!message.trim()}>
              Send reply
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}

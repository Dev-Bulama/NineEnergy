import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Pause, Play, Trash2, Zap, Smartphone, Wifi, Tv } from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import {
  Card,
  Button,
  Input,
  Select,
  Callout,
  Modal,
  Badge,
  Skeleton,
  EmptyState,
  useToast,
} from '../../components/ui/index.js';
import { api } from '../../lib/api.js';
import { useSubmit } from '../../lib/useSubmit.js';
import { formatLagos, lagosToday } from '../../lib/wallet.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const ordinal = (n) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};
const STATUS_TONE = { active: 'success', paused: 'warning', completed: 'neutral' };

export function describeSchedule(s) {
  const time = s.timeOfDay || '09:00';
  switch (s.frequency) {
    case 'daily':
      return `Every day at ${time}`;
    case 'weekly':
      return `Every ${DAYS[s.dayOfWeek ?? 1]} at ${time}`;
    case 'monthly':
      return `Monthly on the ${ordinal(s.dayOfMonth ?? 1)} at ${time}`;
    default:
      return `Once at ${time}`;
  }
}

export const useSchedules = () =>
  useQuery({
    queryKey: ['schedules'],
    queryFn: ({ signal }) => api('/scheduled-purchases', { signal }),
  });

/** Recurring and one-off purchases paid from the wallet when they fall due. */
export default function Scheduled() {
  useDocumentMeta('Scheduled purchases | The Nine Energy');
  const qc = useQueryClient();
  const toast = useToast();
  const q = useSchedules();
  const [cancelling, setCancelling] = useState(null);
  const change = useSubmit(async ({ id, status }) => {
    await api(`/scheduled-purchases/${id}`, { method: 'PATCH', body: { status } });
    qc.invalidateQueries({ queryKey: ['schedules'] });
    toast.success(
      status === 'paused' ? 'Paused.' : status === 'active' ? 'Resumed.' : 'Schedule cancelled.',
    );
    return true;
  });
  const items = q.data?.items || [];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-3xl font-bold">Scheduled purchases</h1>
          <p className="mt-1 text-muted">
            We buy automatically from your wallet when each one is due, and remind you the day
            before.
          </p>
        </div>
        <Button as={Link} to="/app/services" leftIcon={CalendarClock}>
          New schedule
        </Button>
      </div>

      {change.error && <Callout tone="danger">{change.error.message}</Callout>}

      {q.isPending ? (
        <div className="space-y-3">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
      ) : q.isError ? (
        <Callout tone="danger">We couldn’t load your schedules. Refresh to try again.</Callout>
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            icon={CalendarClock}
            title="Nothing scheduled yet"
            description="Start a purchase as usual, then choose “Repeat this automatically” on the review step."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                {[
                  ['airtime', 'Airtime', Smartphone],
                  ['data', 'Data', Wifi],
                  ['electricity-bill', 'Electricity', Zap],
                  ['tv-subscription', 'Cable TV', Tv],
                ].map(([slug, label, Icon]) => (
                  <Button
                    key={slug}
                    as={Link}
                    to={`/app/buy/${slug}`}
                    variant="secondary"
                    size="sm"
                    leftIcon={Icon}
                  >
                    {label}
                  </Button>
                ))}
              </div>
            }
          />
        </Card>
      ) : (
        <ul className="space-y-3" aria-label="Schedules">
          {items.map((s) => (
            <li key={s.id}>
              <Card className="flex flex-col gap-4 sm:flex-row sm:items-center">
                <div className="flex min-w-0 flex-1 items-start gap-4">
                  {s.service?.image ? (
                    <img
                      src={s.service.image}
                      alt=""
                      className="h-12 w-12 shrink-0 rounded-lg object-contain"
                    />
                  ) : (
                    <span className="grid h-12 w-12 shrink-0 place-items-center rounded-lg bg-primary/10">
                      <CalendarClock className="h-6 w-6 text-primary" aria-hidden />
                    </span>
                  )}
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-heading text-lg font-semibold">
                        {s.label || s.service?.name || 'Purchase'}
                      </h2>
                      <Badge tone={STATUS_TONE[s.status] || 'neutral'}>
                        {s.status.charAt(0).toUpperCase() + s.status.slice(1)}
                      </Badge>
                    </div>
                    <p className="truncate text-sm text-muted">
                      {[s.variationName, s.beneficiary, s.amount != null && formatNaira(s.amount)]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    <p className="text-sm">
                      {describeSchedule(s)}
                      {s.status === 'active' && s.nextRunAt && (
                        <span className="text-muted"> · Next: {formatLagos(s.nextRunAt)}</span>
                      )}
                    </p>
                    {s.lastResult && s.lastResult !== 'success' && s.lastMessage && (
                      <p className="text-sm text-warning">Last run: {s.lastMessage}</p>
                    )}
                  </div>
                </div>
                {s.status !== 'completed' && (
                  <div className="flex gap-2 sm:shrink-0">
                    {s.status === 'active' ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        leftIcon={Pause}
                        onClick={() => change.run({ id: s.id, status: 'paused' })}
                        aria-label={`Pause ${s.label || s.service?.name}`}
                      >
                        Pause
                      </Button>
                    ) : (
                      <Button
                        variant="secondary"
                        size="sm"
                        leftIcon={Play}
                        onClick={() => change.run({ id: s.id, status: 'active' })}
                        aria-label={`Resume ${s.label || s.service?.name}`}
                      >
                        Resume
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      leftIcon={Trash2}
                      onClick={() => setCancelling(s)}
                      aria-label={`Cancel ${s.label || s.service?.name}`}
                    >
                      Cancel
                    </Button>
                  </div>
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}

      <Modal
        open={Boolean(cancelling)}
        onClose={() => setCancelling(null)}
        size="sm"
        title="Cancel this schedule?"
        description="No more automatic purchases will be made. Past purchases aren’t affected."
      >
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setCancelling(null)}>
            Keep it
          </Button>
          <Button
            variant="danger"
            loading={change.pending}
            onClick={async () => {
              if (await change.run({ id: cancelling.id, status: 'cancelled' })) setCancelling(null);
            }}
          >
            Cancel schedule
          </Button>
        </div>
      </Modal>
    </div>
  );
}

/** Turn the order on the buy screen into a schedule. Confirmed with the PIN once, now. */
export function RepeatModal({ open, onClose, hasPin, service, order, summary }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState({});
  useEffect(() => {
    if (open)
      setForm({
        frequency: 'monthly',
        dayOfWeek: '1',
        dayOfMonth: String(Math.min(28, Number(lagosToday().slice(8)))),
        timeOfDay: '09:00',
        startDate: lagosToday(1),
        label: '',
        pin: '',
      });
  }, [open]);
  const set = (k, v) => {
    setForm((f) => ({ ...f, [k]: v }));
    submit.clearField(k);
  };
  const submit = useSubmit(async () => {
    const r = await api('/scheduled-purchases', {
      method: 'POST',
      body: {
        ...order,
        frequency: form.frequency,
        dayOfWeek: form.frequency === 'weekly' ? Number(form.dayOfWeek) : undefined,
        dayOfMonth: form.frequency === 'monthly' ? Number(form.dayOfMonth) : undefined,
        startDate: form.frequency === 'once' ? form.startDate : undefined,
        timeOfDay: form.timeOfDay,
        label: form.label.trim() || undefined,
        pin: form.pin,
      },
    });
    qc.invalidateQueries({ queryKey: ['schedules'] });
    toast.success(`Scheduled. Next purchase: ${formatLagos(r.schedule.nextRunAt)}.`);
    onClose();
    return r;
  });
  const pinError = ['PIN_INVALID', 'PIN_LOCKED'].includes(submit.error?.code)
    ? submit.error.message
    : submit.fields.pin;
  const formError =
    submit.error && !pinError && !Object.keys(submit.fields).length ? submit.error.message : null;

  return (
    <Modal
      open={open}
      onClose={() => !submit.pending && onClose()}
      title="Repeat this purchase"
      description={summary}
      dismissible={!submit.pending}
    >
      {!hasPin ? (
        <div className="space-y-4">
          <Callout tone="warning">Set a 4-digit transaction PIN first.</Callout>
          <Button as={Link} to="/app/settings/security#pin" className="w-full">
            Set PIN
          </Button>
        </div>
      ) : (
        <form
          noValidate
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit.run();
          }}
        >
          {formError && <Callout tone="danger">{formError}</Callout>}
          <Select
            label="How often"
            value={form.frequency}
            onChange={(e) => set('frequency', e.target.value)}
            options={[
              { value: 'once', label: 'Once, on a date' },
              { value: 'daily', label: 'Every day' },
              { value: 'weekly', label: 'Every week' },
              { value: 'monthly', label: 'Every month' },
            ]}
          />
          <div className="grid grid-cols-2 gap-3">
            {form.frequency === 'weekly' && (
              <Select
                label="Day"
                value={form.dayOfWeek}
                onChange={(e) => set('dayOfWeek', e.target.value)}
                error={submit.fields.dayOfWeek}
                options={DAYS.map((d, i) => ({ value: String(i), label: d }))}
              />
            )}
            {form.frequency === 'monthly' && (
              <Select
                label="Day of month"
                value={form.dayOfMonth}
                onChange={(e) => set('dayOfMonth', e.target.value)}
                error={submit.fields.dayOfMonth}
                options={Array.from({ length: 28 }, (_, i) => ({
                  value: String(i + 1),
                  label: ordinal(i + 1),
                }))}
              />
            )}
            {form.frequency === 'once' && (
              <Input
                label="Date"
                type="date"
                min={lagosToday()}
                value={form.startDate}
                onChange={(e) => set('startDate', e.target.value)}
                error={submit.fields.startDate}
              />
            )}
            <Input
              label="Time (Lagos)"
              type="time"
              step={900}
              value={form.timeOfDay}
              onChange={(e) => set('timeOfDay', e.target.value)}
              error={submit.fields.timeOfDay}
              className={form.frequency === 'daily' ? 'col-span-2' : undefined}
            />
          </div>
          <Input
            label="Name (optional)"
            placeholder={`e.g. Mum’s ${service.shortName}`}
            maxLength={80}
            value={form.label}
            onChange={(e) => set('label', e.target.value)}
          />
          <Input
            label="Transaction PIN"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            maxLength={4}
            value={form.pin}
            onChange={(e) => set('pin', e.target.value.replace(/\D/g, '').slice(0, 4))}
            placeholder="••••"
            error={pinError}
            hint="Your PIN authorises every purchase in this schedule."
            inputClassName="text-center font-heading text-2xl tracking-[0.6em] placeholder:tracking-[0.6em]"
          />
          {Object.entries(submit.fields)
            .filter(
              ([k]) => !['pin', 'dayOfWeek', 'dayOfMonth', 'startDate', 'timeOfDay'].includes(k),
            )
            .map(([k, msg]) => (
              <p key={k} role="alert" className="text-sm text-danger">
                {msg}
              </p>
            ))}
          <Button
            type="submit"
            className="w-full"
            loading={submit.pending}
            disabled={form.pin?.length !== 4}
          >
            Schedule it
          </Button>
        </form>
      )}
    </Modal>
  );
}

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BellRing, CheckCircle2 } from 'lucide-react';
import { Button, Callout, Input } from '../ui/index.js';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useSubmit } from '../../lib/useSubmit.js';
import { SOON_COPY } from '../../lib/comingSoon.js';

/**
 * "Tell me when it launches" for a coming-soon service. Signed-in customers join in one tap;
 * visitors leave an email (and optionally a phone number).
 */
export default function WaitlistForm({ product, id }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const copy = SOON_COPY[product];
  const mine = useQuery({
    queryKey: ['waitlist', 'me'],
    queryFn: () => api('/waitlist/me'),
    enabled: Boolean(user),
  });
  const [form, setForm] = useState({ email: '', phone: '', website: '' });
  const [done, setDone] = useState(false);
  const join = useSubmit(async () => {
    await api('/waitlist', {
      method: 'POST',
      body: user
        ? { product }
        : {
            product,
            email: form.email.trim() || undefined,
            phone: form.phone.trim() || undefined,
            website: form.website || undefined,
          },
    });
    setDone(true);
    if (user) await qc.invalidateQueries({ queryKey: ['waitlist', 'me'] });
  });
  const joined = done || mine.data?.products?.includes(product);

  return (
    <div id={id} className="flex w-full flex-col gap-4 text-left" aria-live="polite">
      <div className="flex items-center gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-primary/15 text-primary">
          <BellRing className="h-5 w-5" aria-hidden />
        </span>
        <div>
          <p className="font-heading text-lg font-semibold">Coming soon</p>
          <p className="text-sm text-muted">We’ll let you know when {copy.short} launches.</p>
        </div>
      </div>
      {joined ? (
        <Callout tone="success" icon={CheckCircle2}>
          You’re on the list. We’ll {user ? 'notify you' : 'email you'} when {copy.short}{' '}
          {copy.area ? 'starts in your area' : 'are available'}.
        </Callout>
      ) : (
        <form
          className="flex flex-col gap-3"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            join.run();
          }}
        >
          {join.error && !Object.keys(join.fields).length && (
            <Callout tone="danger">{join.error.message}</Callout>
          )}
          {!user && (
            <>
              <Input
                label="Email"
                type="email"
                autoComplete="email"
                required
                value={form.email}
                error={join.fields.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
              <Input
                label="Phone number (optional)"
                type="tel"
                autoComplete="tel"
                inputMode="tel"
                value={form.phone}
                error={join.fields.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
              {/* Honeypot: hidden from people, filled in by bots. */}
              <input
                type="text"
                name="website"
                tabIndex={-1}
                autoComplete="off"
                aria-hidden="true"
                className="hidden"
                value={form.website}
                onChange={(e) => setForm({ ...form, website: e.target.value })}
              />
            </>
          )}
          <Button type="submit" loading={join.pending} leftIcon={BellRing} fullWidth>
            Notify me
          </Button>
          <p className="text-xs text-muted">We’ll only use this to tell you about {copy.short}.</p>
        </form>
      )}
    </div>
  );
}

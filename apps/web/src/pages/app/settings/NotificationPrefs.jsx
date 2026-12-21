import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import { Card, Callout, Skeleton, Toggle, useToast } from '../../../components/ui/index.js';
import { api } from '../../../lib/api.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';

const CHANNELS = { email: 'Email', sms: 'SMS', push: 'App push' };

/** Which messages go by email/SMS/push. In-app notifications are always kept. */
export default function NotificationPrefs() {
  useDocumentMeta('Notification settings | The Nine Energy');
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({
    queryKey: ['notification-prefs'],
    queryFn: ({ signal }) => api('/notifications/preferences', { signal }),
  });
  const set = async (cat, ch, on) => {
    const prev = q.data;
    qc.setQueryData(['notification-prefs'], {
      ...prev,
      preferences: { ...prev.preferences, [cat]: { ...prev.preferences[cat], [ch]: on } },
    });
    try {
      const r = await api('/notifications/preferences', {
        method: 'PUT',
        body: { preferences: { [cat]: { [ch]: on } } },
      });
      qc.setQueryData(['notification-prefs'], { ...prev, preferences: r.preferences });
    } catch (err) {
      qc.setQueryData(['notification-prefs'], prev);
      toast.error(err.message);
    }
  };
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-heading text-3xl font-bold">Notifications</h1>
        <p className="mt-2 text-muted">
          Everything also appears in your notification centre. Security alerts (new sign-ins,
          password changes) are always emailed.
        </p>
      </div>
      {q.isPending && <Skeleton className="h-80" />}
      {q.isError && <Callout tone="danger">We couldn’t load your settings.</Callout>}
      {q.data && (
        <Card padded={false}>
          <ul className="divide-y divide-line">
            {Object.entries(q.data.catalogue).map(([cat, meta]) => (
              <li key={cat} className="flex flex-wrap items-center gap-4 p-5">
                <Bell className="h-5 w-5 shrink-0 text-primary" aria-hidden />
                <div className="min-w-0 flex-1">
                  <h2 className="font-heading font-semibold">{meta.label}</h2>
                  <p className="text-sm text-muted">{meta.description}</p>
                </div>
                <div className="flex flex-wrap gap-5">
                  {Object.keys(meta.channels).map((ch) => (
                    <span key={ch} className="flex items-center gap-2 text-sm">
                      <Toggle
                        checked={q.data.preferences[cat]?.[ch] ?? false}
                        onChange={(on) => set(cat, ch, on)}
                        label={`${meta.label}: ${CHANNELS[ch]}`}
                      />
                      <span aria-hidden>{CHANNELS[ch]}</span>
                    </span>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <p className="text-sm text-muted">App push notifications arrive with the mobile app.</p>
    </div>
  );
}

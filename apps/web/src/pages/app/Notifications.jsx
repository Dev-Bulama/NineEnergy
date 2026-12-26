import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  ReceiptText,
  Wallet,
  ShieldCheck,
  CalendarClock,
  Headphones,
  Megaphone,
  Bell,
  CheckCheck,
  Settings,
  Shield,
} from 'lucide-react';
import { Card, Button, Callout, Skeleton, EmptyState } from '../../components/ui/index.js';
import { useNotifications, markRead, markAllRead, useUnread } from '../../lib/notifications.js';
import { formatLagos } from '../../lib/wallet.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';
import { cn } from '../../lib/cn.js';

const ICONS = {
  transactions: ReceiptText,
  wallet: Wallet,
  security: ShieldCheck,
  reminders: CalendarClock,
  support: Headphones,
  promotions: Megaphone,
  staff: Shield,
};

/** Notification centre: everything we've told the customer, newest first. */
export default function Notifications() {
  useDocumentMeta('Notifications | The Nine Energy');
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const q = useNotifications(unreadOnly ? { unread: '1' } : {});
  const unread = useUnread(true).data ?? 0;
  const items = q.data?.pages.flatMap((p) => p.items) || [];

  const open = async (n) => {
    if (!n.readAt) await markRead(qc, n.id).catch(() => {});
    if (n.link) navigate(n.link);
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-3xl font-bold">Notifications</h1>
          <p className="mt-1 text-muted">{unread ? `${unread} unread` : 'You’re all caught up.'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            leftIcon={CheckCheck}
            disabled={!unread}
            onClick={() => markAllRead(qc)}
          >
            Mark all as read
          </Button>
          <Button
            as={Link}
            to="/app/settings/notifications"
            variant="ghost"
            size="sm"
            leftIcon={Settings}
          >
            Preferences
          </Button>
        </div>
      </div>
      <div role="tablist" aria-label="Show" className="flex gap-2">
        {[
          [false, 'All'],
          [true, 'Unread'],
        ].map(([value, label]) => (
          <button
            key={label}
            type="button"
            role="tab"
            aria-selected={unreadOnly === value}
            onClick={() => setUnreadOnly(value)}
            className={cn(
              'rounded-full border px-4 py-2 text-[15px] font-medium',
              unreadOnly === value
                ? 'border-primary bg-primary/15 text-white'
                : 'border-line hover:border-line-strong',
            )}
          >
            {label}
          </button>
        ))}
      </div>
      {q.isError && (
        <Callout tone="danger">We couldn’t load notifications. Refresh to try again.</Callout>
      )}
      <Card padded={false} role="tabpanel" aria-label={unreadOnly ? 'Unread' : 'All'}>
        {q.isPending && (
          <div className="space-y-3 p-4">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-16" />
            ))}
          </div>
        )}
        {q.data && items.length === 0 && (
          <EmptyState
            icon={Bell}
            title={unreadOnly ? 'No unread notifications' : 'No notifications yet'}
            description="Receipts, refunds, wallet top-ups and support replies show up here."
          />
        )}
        {items.length > 0 && (
          <ul className="divide-y divide-line">
            {items.map((n) => {
              const Icon = ICONS[n.category] || Bell;
              return (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => open(n)}
                    className={cn(
                      'flex w-full items-start gap-4 px-4 py-4 text-left hover:bg-white/[0.03] sm:px-5',
                      !n.readAt && 'bg-primary/[0.04]',
                    )}
                  >
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface-3">
                      <Icon className="h-5 w-5 text-primary" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-start gap-2">
                        <span className={cn('flex-1 font-heading', !n.readAt && 'font-semibold')}>
                          {n.title}
                        </span>
                        {!n.readAt && (
                          <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-primary">
                            <span className="sr-only">Unread</span>
                          </span>
                        )}
                      </span>
                      <span className="mt-0.5 block text-[15px] text-white/80">{n.body}</span>
                      <span className="mt-1 block text-xs text-muted">
                        {formatLagos(n.createdAt)}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {q.hasNextPage && (
          <div className="border-t border-line p-4 text-center">
            <Button
              variant="secondary"
              size="sm"
              loading={q.isFetchingNextPage}
              onClick={() => q.fetchNextPage()}
            >
              Load more
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}

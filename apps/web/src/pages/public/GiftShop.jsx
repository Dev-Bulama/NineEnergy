import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Gift, ShoppingCart, Sparkles, Store } from 'lucide-react';
import PageHeader from '../../components/public/PageHeader.jsx';
import { Button, Callout, Card, EmptyState, Skeleton } from '../../components/ui/index.js';
import { GiftGrid } from '../../components/app/GiftGrid.jsx';
import { Pickup } from '../app/GiftShop.jsx';
import { useAuth } from '../../lib/auth.jsx';
import { api } from '../../lib/api.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';

const STEPS = [
  [
    ShoppingCart,
    'Buy as usual',
    'Every successful airtime, data, electricity, TV or exam PIN purchase earns 1 point.',
  ],
  [Sparkles, 'Collect points', 'Watch your points grow in your gift shop.'],
  [Gift, 'Claim a gift', 'Swap points for airtime, data or a gift like a power bank.'],
  [
    Store,
    'Collect it',
    'Airtime and data are sent to your phone; other gifts are collected at our office.',
  ],
];

/** /gift-shop: the gifts anyone can browse. Signing in is needed to earn points and claim. */
export default function PublicGiftShop() {
  useDocumentMeta(
    'Gift shop | The Nine Energy',
    'Earn a point on every purchase with The Nine Energy and swap your points for airtime, data and gifts.',
  );
  const { user } = useAuth();
  const q = useQuery({
    queryKey: ['gift-shop', 'catalogue'],
    queryFn: ({ signal }) => api('/gift-shop/catalogue', { signal }),
  });
  return (
    <>
      <PageHeader
        eyebrow="Gift shop"
        title="Buy, earn points, get gifts"
        subtitle="Every purchase earns you a point. Swap your points for the gifts below."
      />
      <section className="mx-auto max-w-6xl space-y-10 px-4 py-12 sm:px-6">
        <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="How it works">
          {STEPS.map(([Icon, title, text], i) => (
            <li key={title}>
              <Card className="h-full">
                <span className="grid h-11 w-11 place-items-center rounded-full bg-primary/15 text-primary">
                  <Icon className="h-5 w-5" aria-hidden />
                </span>
                <p className="mt-4 font-heading text-lg font-semibold">
                  {i + 1}. {title}
                </p>
                <p className="mt-2 text-[15px] text-muted">{text}</p>
              </Card>
            </li>
          ))}
        </ol>
        <div className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 className="font-heading text-2xl font-bold">Gifts you can get</h2>
            {!user && (
              <div className="flex flex-wrap gap-3">
                <Button as={Link} to="/signup" variant="secondary">
                  Create an account
                </Button>
                <Button as={Link} to="/login?next=%2Fapp%2Fgift-shop">
                  Sign in
                </Button>
              </div>
            )}
          </div>
          {q.isPending ? (
            <Skeleton className="h-96" />
          ) : q.isError ? (
            <Callout tone="danger">We couldn’t load the gifts. Refresh to try again.</Callout>
          ) : !q.data.enabled ? (
            <Callout tone="info">The gift shop is closed right now.</Callout>
          ) : q.data.items.length === 0 ? (
            <Card>
              <EmptyState
                icon={Gift}
                title="Gifts are coming soon"
                description="Start buying now: your points will be waiting."
              />
            </Card>
          ) : (
            <>
              <Pickup pickup={q.data.pickup} />
              <GiftGrid items={q.data.items} signedInHref={user ? '/app/gift-shop' : null} />
            </>
          )}
        </div>
      </section>
    </>
  );
}

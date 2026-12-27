import { Link } from 'react-router-dom';
import { Package, Phone, Wifi } from 'lucide-react';
import { Badge, Button } from '../ui/index.js';

export const GIFT_KIND = {
  airtime: { label: 'Airtime', icon: Phone },
  data: { label: 'Data', icon: Wifi },
  physical: { label: 'Collect at our office', icon: Package },
};

export const pts = (n) => `${n.toLocaleString()} point${n === 1 ? '' : 's'}`;

/**
 * The gifts as picture cards: image, name, points and how close the customer is. Signed out
 * (`balance` null), each card asks them to sign in, since points are earned by buying.
 */
export function GiftGrid({
  items,
  balance = null,
  onClaim,
  signInTo = '/app/gift-shop',
  signedInHref = null,
}) {
  return (
    <ul
      className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 lg:grid-cols-3"
      aria-label="Gifts"
    >
      {items.map((g) => {
        const K = GIFT_KIND[g.kind];
        const signedIn = balance !== null;
        const short = signedIn ? Math.max(0, g.points - balance) : g.points;
        const progress = signedIn ? Math.min(100, Math.round((balance / g.points) * 100)) : 0;
        return (
          <li key={g.id}>
            <article className="group flex h-full flex-col overflow-hidden rounded-card border border-line bg-surface shadow-sm transition hover:-translate-y-0.5 hover:border-primary/60">
              <div className="relative flex aspect-square items-center justify-center bg-gradient-to-br from-primary/15 via-surface-2 to-surface-2">
                {g.image ? (
                  <img
                    src={g.image}
                    alt={g.name}
                    loading="lazy"
                    className="h-full w-full object-contain p-4 transition group-hover:scale-105"
                  />
                ) : (
                  <K.icon className="h-20 w-20 text-primary" aria-hidden />
                )}
                <span className="absolute left-3 top-3 rounded-full bg-black/80 px-3 py-1 font-heading text-sm font-bold text-primary">
                  {pts(g.points)}
                </span>
                {!g.inStock && (
                  <span className="absolute right-3 top-3">
                    <Badge tone="warning">Out of stock</Badge>
                  </span>
                )}
              </div>
              <div className="flex flex-1 flex-col gap-3 p-4">
                <div className="flex-1">
                  <h3 className="font-heading text-lg font-semibold [overflow-wrap:anywhere]">
                    {g.name}
                  </h3>
                  {g.description && (
                    <p className="mt-1 text-sm text-muted [overflow-wrap:anywhere]">
                      {g.description}
                    </p>
                  )}
                  <p className="mt-2 flex items-center gap-1.5 text-xs text-muted">
                    <K.icon className="h-4 w-4" aria-hidden /> {K.label}
                  </p>
                </div>
                {signedIn && (
                  <div>
                    <div
                      className="h-2 overflow-hidden rounded-full bg-surface-2"
                      role="progressbar"
                      aria-label={`Your points towards ${g.name}`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={progress}
                    >
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                    <p className="mt-1 text-xs text-muted">
                      {short > 0 ? `${pts(short)} to go` : 'You have enough points'}
                    </p>
                  </div>
                )}
                {signedIn ? (
                  <Button size="sm" disabled={short > 0 || !g.inStock} onClick={() => onClaim(g)}>
                    {short > 0 ? `${short.toLocaleString()} more needed` : 'Claim'}
                    <span className="sr-only"> {short > 0 ? `for ${g.name}` : g.name}</span>
                  </Button>
                ) : (
                  <Button
                    as={Link}
                    size="sm"
                    to={signedInHref || `/login?next=${encodeURIComponent(signInTo)}`}
                  >
                    {signedInHref ? 'Claim in my gift shop' : 'Sign in to claim'}
                    <span className="sr-only"> {g.name}</span>
                  </Button>
                )}
              </div>
            </article>
          </li>
        );
      })}
    </ul>
  );
}

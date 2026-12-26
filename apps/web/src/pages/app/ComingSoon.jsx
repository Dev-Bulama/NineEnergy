import { Link, Navigate, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Droplet, Flame, GraduationCap } from 'lucide-react';
import { Button, Card } from '../../components/ui/index.js';
import WaitlistForm from '../../components/public/WaitlistForm.jsx';
import { SOON_COPY, SOON_SERVICES } from '../../lib/comingSoon.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';

const DETAILS = {
  gas: {
    icon: Flame,
    points: [
      'Refills and new cylinders, 3 kg to 50 kg',
      'Pick a delivery slot that suits you',
      'Track your order until it arrives',
      'Pay from your wallet',
    ],
  },
  neco: {
    icon: GraduationCap,
    tagline: 'Result checker and registration PINs. Launching soon.',
    points: [
      'NECO result checker PINs',
      'NECO registration PINs',
      'PIN shown on your receipt and sent by email',
      'Pay from your wallet',
    ],
  },
  oil: {
    icon: Droplet,
    points: [
      'Petrol, diesel and engine oil',
      'Order by litres or by amount',
      'For homes, businesses, estates and generators',
      'Pay from your wallet',
    ],
  },
};

/** Services in coming-soon mode (gas and oil delivery, NECO PINs), with a waitlist. */
export default function ComingSoon() {
  const { product } = useParams();
  const copy = SOON_COPY[product];
  useDocumentMeta(copy ? `${copy.name} | The Nine Energy` : 'The Nine Energy');
  if (!SOON_SERVICES.includes(product)) return <Navigate to="/app/services" replace />;
  const { icon: Icon, points, tagline } = DETAILS[product];
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Button as={Link} to="/app/services" variant="ghost" size="sm" leftIcon={ArrowLeft}>
        Pay bills
      </Button>
      <div className="flex items-center gap-4">
        <span className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-primary/15 text-primary">
          <Icon className="h-7 w-7" aria-hidden />
        </span>
        <div>
          <h1 className="font-heading text-3xl font-bold">{copy.name}</h1>
          <p className="mt-1 text-muted">{tagline || 'Delivered to your door. Launching soon.'}</p>
        </div>
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <Card>
          <h2 className="font-heading text-lg font-semibold">What’s coming</h2>
          <ul className="mt-4 space-y-3">
            {points.map((p) => (
              <li key={p} className="flex gap-3 text-[15px]">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
                {p}
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <WaitlistForm product={product} />
        </Card>
      </div>
    </div>
  );
}

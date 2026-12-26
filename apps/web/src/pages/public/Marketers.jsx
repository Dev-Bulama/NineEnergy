import { Link } from 'react-router-dom';
import { ArrowRight, Megaphone, ShoppingCart, UserPlus, Users } from 'lucide-react';
import PageHeader from '../../components/public/PageHeader.jsx';
import { Button, Card } from '../../components/ui/index.js';
import { useAuth } from '../../lib/auth.jsx';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';

const STEPS = [
  [ShoppingCart, 'Be a customer', 'Create an account and buy airtime, data, electricity or TV.'],
  [Megaphone, 'Join as a marketer', 'Open Marketer in your dashboard and get your marketer code.'],
  [UserPlus, 'Share your code', 'People enter it when they create their account.'],
  [Users, 'Track your sign-ups', 'See everyone you signed up, and who has started buying.'],
];

/** /marketers: what the marketer programme is and how to join (from a customer account). */
export default function Marketers() {
  useDocumentMeta(
    'Marketers | The Nine Energy',
    'Customers of The Nine Energy can become marketers and sign up new customers with their own code.',
  );
  const { user } = useAuth();
  return (
    <>
      <PageHeader
        eyebrow="Marketers"
        title="Bring your people to The Nine Energy"
        subtitle="Already buying with us? Become a marketer and sign others up with your own code."
      />
      <section className="mx-auto max-w-5xl space-y-10 px-4 py-12 sm:px-6">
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
        <Card className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-heading text-xl font-semibold">Ready to start?</p>
            <p className="mt-1 text-muted">
              Marketers need a customer account with at least one successful purchase.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            {user ? (
              <Button as={Link} to="/app/marketer" rightIcon={ArrowRight}>
                Go to Marketer
              </Button>
            ) : (
              <>
                <Button as={Link} to="/login?next=%2Fapp%2Fmarketer" rightIcon={ArrowRight}>
                  Sign in to join
                </Button>
                <Button as={Link} to="/signup" variant="secondary">
                  Create an account
                </Button>
              </>
            )}
          </div>
        </Card>
      </section>
    </>
  );
}

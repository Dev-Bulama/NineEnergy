import { Link } from 'react-router-dom';
import { ShieldCheck, KeyRound, Wallet } from 'lucide-react';
import { Card, Button } from '../../components/ui/index.js';
import { useAuth } from '../../lib/auth.jsx';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';

/** Signed-in landing. The full dashboard (mockup 04) arrives with wallets and purchases. */
export default function Home() {
  useDocumentMeta('Dashboard | The Nine Energy');
  const { user } = useAuth();
  const tasks = [
    !user.hasPin && {
      icon: KeyRound,
      title: 'Set your transaction PIN',
      text: 'You’ll use it to approve every purchase.',
      to: '/app/settings/security#pin',
      cta: 'Set PIN',
    },
    user.twoFactorMethod === 'none' && {
      icon: ShieldCheck,
      title: 'Turn on two-step verification',
      text: 'Protect your wallet with an authenticator app or SMS code.',
      to: '/app/settings/security#two-factor',
      cta: 'Turn on',
    },
  ].filter(Boolean);
  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-heading text-3xl font-bold">
          Welcome, <span className="text-primary">{user.firstName}</span>
        </h1>
        <p className="mt-2 text-muted">Your account is ready.</p>
      </div>
      {tasks.length > 0 && (
        <section aria-labelledby="setup-h" className="space-y-4">
          <h2 id="setup-h" className="font-heading text-xl font-semibold">
            Finish setting up
          </h2>
          <div className="grid gap-4 md:grid-cols-2">
            {tasks.map(({ icon: Icon, title, text, to, cta }) => (
              <Card key={title} className="flex items-center gap-4 p-5">
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-primary/15 text-primary">
                  <Icon className="h-6 w-6" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="font-heading font-semibold">{title}</h3>
                  <p className="text-sm text-muted">{text}</p>
                </div>
                <Button as={Link} to={to} size="sm">
                  {cta}
                </Button>
              </Card>
            ))}
          </div>
        </section>
      )}
      <Card className="flex flex-wrap items-center gap-4 p-5">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-primary/15 text-primary">
          <Wallet className="h-6 w-6" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-heading font-semibold">Your wallet</h2>
          <p className="text-sm text-muted">
            Fund it by card, bank, USSD or transfer. Purchases switch on next.
          </p>
        </div>
        <Button as={Link} to="/app/wallet" size="sm">
          Open wallet
        </Button>
      </Card>
    </div>
  );
}

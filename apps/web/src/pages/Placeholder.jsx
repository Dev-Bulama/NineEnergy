import { Zap, Flame, Droplet, ShieldCheck, ArrowRight } from 'lucide-react';
import BrandLogo from '../components/BrandLogo.jsx';
import { useApiHealth } from '../hooks.js';

const PILLARS = [
  { icon: Zap, label: 'Electricity' },
  { icon: Flame, label: 'Gas' },
  { icon: Droplet, label: 'Oil' },
];

const STATUS_STYLE = {
  checking: 'bg-surface-2 text-muted',
  ok: 'bg-success/15 text-success',
  degraded: 'bg-primary/15 text-primary',
  offline: 'bg-danger/15 text-danger',
};

export default function Placeholder() {
  const health = useApiHealth();
  return (
    <div className="relative min-h-screen overflow-hidden">
      <div
        aria-hidden
        className="pointer-events-none absolute -right-40 -top-40 h-[32rem] w-[32rem] rounded-full bg-flame/20 blur-3xl"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -bottom-40 -left-40 h-[28rem] w-[28rem] rounded-full bg-primary/10 blur-3xl"
      />

      <header className="relative mx-auto flex max-w-6xl items-center justify-between px-5 py-5 md:px-8">
        <BrandLogo />
        <span
          data-testid="api-status"
          className={`rounded-full px-3 py-1 text-xs font-medium ${STATUS_STYLE[health]}`}
        >
          API: {health}
        </span>
      </header>

      <main className="relative mx-auto flex max-w-6xl flex-col items-start px-5 pb-16 pt-10 md:px-8 md:pt-20">
        <span className="mb-6 inline-flex items-center gap-2 rounded-full border border-flame/40 bg-surface-1 px-4 py-1.5 text-sm">
          <Zap className="h-4 w-4 text-primary" aria-hidden /> Fast • Secure • Reliable
        </span>
        <h1 className="text-4xl font-extrabold leading-tight sm:text-5xl md:text-6xl">
          The Nine Energy
          <span className="block text-primary">Powering Your Life</span>
        </h1>
        <p className="mt-5 max-w-xl text-lg text-muted">
          Electricity tokens, data, airtime, gas, oil and more, quickly, securely and at the best
          rates. We are building something great.
        </p>
        <p className="mt-4 font-script text-3xl text-primary">Top Up. Pay Bills. Live Better.</p>

        <a
          href="#"
          className="mt-8 inline-flex items-center gap-2 rounded-full bg-primary px-7 py-3.5 font-heading font-semibold text-black shadow-glow transition hover:bg-primary-hover"
        >
          Coming soon <ArrowRight className="h-5 w-5" aria-hidden />
        </a>

        <ul className="mt-14 grid w-full grid-cols-1 gap-4 sm:grid-cols-3">
          {PILLARS.map(({ icon: Icon, label }) => (
            <li
              key={label}
              className="flex items-center gap-4 rounded-card border border-line bg-surface-1 p-5 shadow-card"
            >
              <Icon className="h-8 w-8 text-primary" aria-hidden />
              <span className="font-heading text-lg font-semibold">{label}</span>
            </li>
          ))}
        </ul>

        <p className="mt-10 inline-flex items-center gap-2 text-sm text-muted">
          <ShieldCheck className="h-4 w-4 text-primary" aria-hidden /> Stage 0 placeholder:
          monorepo, API and web are wired up.
        </p>
      </main>
    </div>
  );
}

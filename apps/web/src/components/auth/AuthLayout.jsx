import { Link, Outlet } from 'react-router-dom';
import { ShieldCheck, Zap, Headphones } from 'lucide-react';
import ThemeToggle from '../ThemeToggle.jsx';

const POINTS = [
  { icon: ShieldCheck, text: 'Bank-grade security: encrypted data, transaction PIN and 2FA' },
  { icon: Zap, text: 'Instant delivery of tokens, data and airtime' },
  { icon: Headphones, text: 'Real people on chat, phone and WhatsApp' },
];

/** Split layout for sign-in/up screens: brand panel (desktop) + form column. */
export default function AuthLayout() {
  return (
    <div className="flex min-h-dvh bg-bg">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-primary focus:px-4 focus:py-2 focus:text-black"
      >
        Skip to content
      </a>
      <aside
        data-theme="dark"
        className="relative hidden w-[46%] max-w-[720px] overflow-hidden border-r border-line lg:block"
      >
        <img
          src="/img/hero-b.webp"
          alt=""
          className="absolute inset-0 h-full w-full object-cover object-[70%_center] opacity-70"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-bg via-bg/60 to-bg/20" />
        <div className="relative flex h-full flex-col justify-between p-12">
          <Link to="/" className="flex items-center gap-3" aria-label="The Nine Energy home">
            <img src="/brand/emblem.svg" alt="" className="h-12 w-12" />
            <span className="font-heading text-xl font-extrabold leading-5">
              THE NINE
              <br />
              <span className="text-primary">ENERGY</span>
            </span>
          </Link>
          <div>
            <p className="font-script text-4xl text-primary">Top Up. Pay Bills. Live Better.</p>
            <h2 className="mt-3 max-w-md font-heading text-4xl font-extrabold leading-tight">
              Power, gas and data — <span className="text-primary">one wallet.</span>
            </h2>
            <ul className="mt-8 space-y-4">
              {POINTS.map(({ icon: Icon, text }) => (
                <li key={text} className="flex items-center gap-3 text-[15px] text-white/90">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary/15 text-primary">
                    <Icon className="h-5 w-5" aria-hidden />
                  </span>
                  {text}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </aside>
      <main id="main" className="relative flex flex-1 flex-col">
        <ThemeToggle className="absolute right-6 top-6 hidden lg:grid" />
        <div className="flex items-center justify-between px-5 py-5 sm:px-10 lg:hidden">
          <Link to="/" className="flex items-center gap-2.5" aria-label="The Nine Energy home">
            <img src="/brand/emblem.svg" alt="" className="h-10 w-10" />
            <span className="font-heading text-base font-extrabold leading-4">
              THE NINE
              <br />
              <span className="text-primary">ENERGY</span>
            </span>
          </Link>
          <ThemeToggle />
        </div>
        <div className="flex flex-1 items-start justify-center px-5 pb-12 pt-4 sm:px-10 lg:items-center lg:py-12">
          <div className="w-full max-w-[460px]">
            <Outlet />
          </div>
        </div>
      </main>
    </div>
  );
}

export function AuthHeading({ title, subtitle }) {
  return (
    <div className="mb-8">
      <h1 className="font-heading text-[32px] font-bold leading-tight">{title}</h1>
      {subtitle && <p className="mt-2 text-[16px] text-muted">{subtitle}</p>}
    </div>
  );
}

import { NavLink, Outlet } from 'react-router-dom';
import { cn } from '../../../lib/cn.js';

const TABS = [
  ['profile', 'Profile'],
  ['security', 'Security'],
  ['verification', 'Verification & limits'],
  ['notifications', 'Notifications'],
  ['beneficiaries', 'Saved numbers'],
  ['developers', 'Developers'],
];

/** Settings sections share one tab row; each page has its own heading. */
export default function SettingsLayout() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <nav aria-label="Settings" className="relative -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <ul className="flex min-w-max gap-2 border-b border-line pb-3">
          {TABS.map(([to, label]) => (
            <li key={to}>
              <NavLink
                to={`/app/settings/${to}`}
                className={({ isActive }) =>
                  cn(
                    'block rounded-full px-4 py-2 font-heading text-[15px] font-medium',
                    isActive ? 'bg-primary text-black' : 'text-white/85 hover:bg-white/5',
                  )
                }
              >
                {label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <Outlet />
    </div>
  );
}

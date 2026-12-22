import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { AdminPage, NavTabs } from '../../../components/admin/kit.jsx';
import { useCan, NoPermission } from '../../../components/admin/AdminGate.jsx';

const TABS = [
  { to: '/admin/settings', label: 'General', end: true, perm: 'settings.manage' },
  { to: '/admin/settings/integrations', label: 'Integrations', perm: 'integrations.manage' },
  { to: '/admin/settings/scripts', label: 'Chatbot & scripts', perm: 'scripts.manage' },
  { to: '/admin/settings/roles', label: 'Roles & staff', perm: 'roles.manage' },
];

/** Admin › Settings: one tab per permission (settings, integrations, roles). */
export default function SettingsLayout() {
  const can = useCan();
  const { pathname } = useLocation();
  const tabs = TABS.filter((t) => can(t.perm));
  if (!tabs.length) return <NoPermission />;
  const current = TABS.find((t) => (t.end ? pathname === t.to : pathname.startsWith(t.to)));
  if (current && !can(current.perm)) return <Navigate to={tabs[0].to} replace />;
  return (
    <AdminPage
      title="Settings"
      description="Platform rules, third-party keys and who can do what. Every change is recorded in the audit log."
    >
      {tabs.length > 1 && <NavTabs label="Settings sections" tabs={tabs} />}
      <Outlet />
    </AdminPage>
  );
}

import { Outlet } from 'react-router-dom';
import { AdminPage, NavTabs } from '../../../components/admin/kit.jsx';
import { useCan, NoPermission } from '../../../components/admin/AdminGate.jsx';

const TABS = [
  { to: '/admin/content', end: true, label: 'Banners' },
  { to: '/admin/content/site', label: 'Site text' },
  { to: '/admin/content/pages', label: 'Pages' },
  { to: '/admin/content/faqs', label: 'FAQs' },
  { to: '/admin/content/careers', label: 'Careers' },
  { to: '/admin/content/reviews', label: 'Reviews' },
  { to: '/admin/content/partners', label: 'Partners' },
];

/** Admin › Content: banners (pop-ups, slides, ads, marquee, announcements) and site text. */
export default function ContentLayout() {
  const can = useCan();
  if (!can('content.manage')) return <NoPermission />;
  return (
    <AdminPage
      title="Content"
      description="Banners on web and in the apps, and the text of the public site."
    >
      <NavTabs label="Content sections" tabs={TABS} />
      <Outlet />
    </AdminPage>
  );
}

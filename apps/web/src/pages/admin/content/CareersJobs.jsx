import { useSearchParams } from 'react-router-dom';
import { AdminPage, Tabs } from '../../../components/admin/kit.jsx';
import { useCan, NoPermission } from '../../../components/admin/AdminGate.jsx';
import Careers from './Careers.jsx';
import Applications from './Applications.jsx';

/**
 * Admin › Career & Jobs: job listings (shown on /careers) and the applications people send.
 * Each tab shows only to staff whose role allows it.
 */
export default function CareersJobs() {
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const tabs = [
    can('content.manage') && { value: 'listings', label: 'Job listings' },
    can('careers.applications') && { value: 'applications', label: 'Applications' },
  ].filter(Boolean);
  if (!tabs.length) return <NoPermission />;
  const asked = params.get('tab');
  const tab = tabs.some((t) => t.value === asked) ? asked : tabs[0].value;
  const go = (value, extra = {}) =>
    setParams({ ...(value === 'listings' ? {} : { tab: value }), ...extra });
  return (
    <AdminPage title="Career & Jobs" description="Review job listings and applicant submissions.">
      {tabs.length > 1 && (
        <Tabs label="Career & Jobs sections" value={tab} onChange={(v) => go(v)} tabs={tabs} />
      )}
      <div role="tabpanel" aria-label={tabs.find((t) => t.value === tab).label}>
        {tab === 'listings' ? (
          <Careers
            onApplications={
              can('careers.applications')
                ? (id) => go('applications', { job: String(id) })
                : undefined
            }
          />
        ) : (
          <Applications embedded />
        )}
      </div>
    </AdminPage>
  );
}

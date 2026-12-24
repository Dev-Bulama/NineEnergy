import { useQuery } from '@tanstack/react-query';
import { NavTabs } from '../../../components/admin/kit.jsx';
import { useCan } from '../../../components/admin/AdminGate.jsx';
import { api } from '../../../lib/api.js';

export const kycQueueKey = ['admin', 'kyc'];
export const deletionsKey = ['admin', 'deletion-requests'];
export const tierRequestsKey = ['admin', 'tier-requests'];

/** Users | KYC review | Upgrade requests | Deletion requests | Import, with pending counts. */
export function UsersTabs() {
  const can = useCan();
  const kyc = useQuery({
    queryKey: [...kycQueueKey, 'pending', 1],
    queryFn: () => api('/admin/kyc?status=pending'),
    enabled: can('kyc.review'),
  });
  const del = useQuery({
    queryKey: [...deletionsKey, 'pending'],
    queryFn: () => api('/admin/deletion-requests?status=pending'),
    enabled: can('users.write'),
  });
  const tiers = useQuery({
    queryKey: [...tierRequestsKey, 'pending'],
    queryFn: () => api('/admin/tier-requests?status=pending'),
    enabled: can('users.read'),
  });
  const tabs = [
    { to: '/admin/users', end: true, label: 'All users' },
    can('kyc.review') && { to: '/admin/users/kyc', label: 'KYC review', count: kyc.data?.total },
    can('users.read') && {
      to: '/admin/users/upgrades',
      label: 'Upgrade requests',
      count: tiers.data?.total,
    },
    can('users.write') && {
      to: '/admin/users/deletions',
      label: 'Deletion requests',
      count: del.data?.items.length,
    },
    can('users.write') && { to: '/admin/users/import', label: 'Import' },
  ].filter(Boolean);
  if (tabs.length < 2) return null;
  return <NavTabs label="User sections" tabs={tabs} />;
}

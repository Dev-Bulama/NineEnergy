import { useQuery } from '@tanstack/react-query';
import { api } from './api.js';

/** Unread staff conversations (admin menu badge). Live updates come via notifications. */
export function useStaffUnread(enabled, live) {
  const q = useQuery({
    queryKey: ['staff-messages', 'unread'],
    queryFn: ({ signal }) => api('/admin/messages/unread', { signal }).then((r) => r.count),
    enabled,
    refetchInterval: live ? 120_000 : 45_000,
    staleTime: 10_000,
  });
  return enabled ? (q.data ?? 0) : 0;
}

/** What is waiting for this staff member, totalled per admin page (sidebar badges). */
export function useWorkQueue(enabled, live) {
  const q = useQuery({
    queryKey: ['admin', 'work-queue'],
    queryFn: ({ signal }) => api('/admin/work-queue', { signal }),
    enabled,
    refetchInterval: live ? 120_000 : 45_000,
    staleTime: 10_000,
  });
  return enabled ? q.data?.byNav || {} : {};
}

export const useStaffDirectory = () =>
  useQuery({
    queryKey: ['staff-messages', 'staff'],
    queryFn: ({ signal }) => api('/admin/messages/staff', { signal }),
    staleTime: 5 * 60_000,
  });

export const audienceLabel = (audience, roles = []) =>
  audience === 'all'
    ? 'All staff'
    : roles.find((r) => `role:${r.name}` === audience)?.label || audience?.replace(/^role:/, '');

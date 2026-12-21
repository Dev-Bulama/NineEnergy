import { useQuery } from '@tanstack/react-query';
import { api } from './api.js';

export const useWallet = () =>
  useQuery({ queryKey: ['wallet'], queryFn: ({ signal }) => api('/wallet', { signal }) });

export const useWalletHistory = (params) =>
  useQuery({
    queryKey: ['wallet', 'history', params],
    queryFn: ({ signal }) => {
      const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
      return api(`/wallet/history?${qs}`, { signal });
    },
    placeholderData: (prev) => prev,
  });

/** Today's date in Africa/Lagos as YYYY-MM-DD. */
export function lagosToday(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 864e5);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(d);
}

export const formatLagos = (iso) =>
  new Date(iso).toLocaleString('en-NG', {
    timeZone: 'Africa/Lagos',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

/** Persisted per device: hide the balance on shared screens. */
export function readHidden() {
  try {
    return localStorage.getItem('nine_hide_balance') === '1';
  } catch {
    return false;
  }
}
export function writeHidden(v) {
  try {
    localStorage.setItem('nine_hide_balance', v ? '1' : '0');
  } catch {
    /* private mode */
  }
}

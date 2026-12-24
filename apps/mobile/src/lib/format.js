import { formatNaira } from '@nine/shared';

export const naira = (kobo) => formatNaira(kobo ?? 0);

export function shortDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const date = d.toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });
  const time = d.toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit' });
  return `${date} • ${time}`;
}

export const STATUS = {
  successful: { label: 'Successful', tone: 'success' },
  pending: { label: 'Pending', tone: 'warning' },
  processing: { label: 'Processing', tone: 'warning' },
  failed: { label: 'Failed', tone: 'danger' },
  reversed: { label: 'Reversed', tone: 'info' },
  initiated: { label: 'Started', tone: 'info' },
};

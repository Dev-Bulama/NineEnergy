import { useQuery } from '@tanstack/react-query';
import { formatNaira } from '@nine/shared/money';
import { Badge, Select } from '../../../components/ui/index.js';
import { api } from '../../../lib/api.js';

export const STATE_TONE = {
  active: 'success',
  scheduled: 'info',
  expired: 'neutral',
  paused: 'warning',
};

export function StateBadge({ state }) {
  return (
    <Badge tone={STATE_TONE[state] || 'neutral'} dot>
      {state.charAt(0).toUpperCase() + state.slice(1)}
    </Badge>
  );
}

export const pct = (bp) => `${(bp / 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}%`;

export function promoValue(p) {
  if (p.valueType === 'flat') return `${formatNaira(p.value)} off`;
  return `${pct(p.value)} off${p.maxDiscount != null ? `, up to ${formatNaira(p.maxDiscount)}` : ''}`;
}

const day = (iso) =>
  new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Africa/Lagos',
  });

export function windowText(startsAt, endsAt) {
  if (!startsAt && !endsAt) return 'No end date';
  if (startsAt && !endsAt) return `From ${day(startsAt)}`;
  if (!startsAt) return `Until ${day(endsAt)}`;
  return `${day(startsAt)} – ${day(endsAt)}`;
}

/** "All services" / a category / one service. Value: {type, id?}. */
export function ScopePicker({ value, onChange, error }) {
  const scopes = useQuery({
    queryKey: ['admin', 'promotions', 'scopes'],
    queryFn: () => api('/admin/promotions/scopes'),
    staleTime: 5 * 60_000,
  });
  const cats = scopes.data?.categories || [];
  const options = [{ value: 'all', label: 'All services' }];
  for (const c of cats) {
    options.push({ value: `category:${c.id}`, label: `${c.name} (all)` });
    for (const s of c.services)
      options.push({ value: `service:${s.id}`, label: `${c.name} › ${s.name}` });
  }
  const current = value?.type === 'all' || !value ? 'all' : `${value.type}:${value.id}`;
  return (
    <Select
      label="Applies to"
      options={options}
      value={current}
      error={error}
      onChange={(e) => {
        const [type, id] = e.target.value.split(':');
        onChange(type === 'all' ? { type: 'all' } : { type, id: Number(id) });
      }}
    />
  );
}

import { useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { Select, Input, Button } from '../ui/index.js';
import { lagosToday } from '../../lib/wallet.js';

const shift = (ymd, days) => {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** Named ranges in Lagos days. Each returns { from, to } (inclusive). */
export function presetRange(key, today = lagosToday()) {
  const month = today.slice(0, 7);
  switch (key) {
    case 'today':
      return { from: today, to: today };
    case '7d':
      return { from: shift(today, -6), to: today };
    case '30d':
      return { from: shift(today, -29), to: today };
    case 'last-month': {
      const end = shift(`${month}-01`, -1);
      return { from: `${end.slice(0, 7)}-01`, to: end };
    }
    case 'year':
      return { from: `${today.slice(0, 4)}-01-01`, to: today };
    default:
      return { from: `${month}-01`, to: today };
  }
}

const PRESETS = [
  { value: 'today', label: 'Today' },
  { value: '7d', label: 'Last 7 days' },
  { value: 'month', label: 'This month' },
  { value: '30d', label: 'Last 30 days' },
  { value: 'last-month', label: 'Last month' },
  { value: 'year', label: 'This year' },
  { value: 'custom', label: 'Custom range…' },
];

const label = (ymd) =>
  new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-NG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

export function describeRange({ from, to }) {
  return from === to ? label(from) : `${label(from)} – ${label(to)}`;
}

/** Period filter (mockup 08): presets plus a custom from/to, applied together. */
export default function DateRange({ value, preset, onChange }) {
  const [custom, setCustom] = useState(preset === 'custom');
  const [draft, setDraft] = useState(value);
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="flex items-center gap-2 rounded-input border border-line px-3 py-2 text-sm text-white/85">
        <CalendarDays className="h-4 w-4 text-muted" aria-hidden />
        <span>{describeRange(value)}</span>
      </div>
      <Select
        label="Period"
        className="w-44 [&_label]:sr-only"
        value={custom ? 'custom' : preset}
        onChange={(e) => {
          const key = e.target.value;
          if (key === 'custom') {
            setCustom(true);
            setDraft(value);
            return;
          }
          setCustom(false);
          onChange(presetRange(key), key);
        }}
        options={PRESETS}
      />
      {custom && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.from && draft.to && draft.from <= draft.to) onChange(draft, 'custom');
          }}
        >
          <Input
            label="From"
            type="date"
            className="w-40"
            max={draft.to || lagosToday()}
            value={draft.from}
            onChange={(e) => setDraft({ ...draft, from: e.target.value })}
          />
          <Input
            label="To"
            type="date"
            className="w-40"
            min={draft.from}
            max={lagosToday()}
            value={draft.to}
            onChange={(e) => setDraft({ ...draft, to: e.target.value })}
          />
          <Button type="submit" size="sm" className="mb-1">
            Apply
          </Button>
        </form>
      )}
    </div>
  );
}

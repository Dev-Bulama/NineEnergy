import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Search, UserRound, ReceiptText } from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import { api } from '../../lib/api.js';
import { cn } from '../../lib/cn.js';
import { StatusBadge } from '../ui/index.js';

function useDebounced(value, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Header search (mockup 08): users and transactions, keyboard friendly (combobox). */
export default function AdminSearch({ permissions = [] }) {
  const can = (p) => permissions.includes(p);
  const enabled = can('users.read') || can('transactions.read');
  const navigate = useNavigate();
  const id = useId();
  const ref = useRef(null);
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const q = useDebounced(text.trim());
  const res = useQuery({
    queryKey: ['admin-search', q],
    queryFn: ({ signal }) => api(`/admin/search?q=${encodeURIComponent(q)}`, { signal }),
    enabled: enabled && q.length >= 2,
    staleTime: 10_000,
  });
  const results = [
    ...(res.data?.users || []).map((u) => ({
      key: `u-${u.id}`,
      to: `/admin/users/${u.id}`,
      icon: UserRound,
      title: u.name,
      sub: `${u.email} · ${u.phone}`,
      status: u.status !== 'active' ? u.status : null,
    })),
    ...(res.data?.transactions || []).map((t) => ({
      key: `t-${t.reference}`,
      to: `/admin/transactions/${t.reference}`,
      icon: ReceiptText,
      title: t.reference,
      sub: `${t.beneficiary} · ${formatNaira(t.total)}`,
      status: t.status,
    })),
  ];
  useEffect(() => setActive(0), [q]);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => !ref.current?.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  if (!enabled) return null;

  const go = (r) => {
    setOpen(false);
    setText('');
    navigate(r.to);
  };
  const show = open && q.length >= 2;
  return (
    <div ref={ref} className="relative hidden min-w-0 max-w-xl flex-1 md:block">
      <Search
        className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted"
        aria-hidden
      />
      <input
        type="search"
        role="combobox"
        aria-label="Search users and transactions"
        aria-expanded={show}
        aria-controls={`${id}-list`}
        aria-activedescendant={show && results[active] ? `${id}-${active}` : undefined}
        aria-autocomplete="list"
        placeholder="Search users, transactions…"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false);
          if (!results.length) return;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => (a + 1) % results.length);
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => (a - 1 + results.length) % results.length);
          } else if (e.key === 'Enter') {
            e.preventDefault();
            go(results[active]);
          }
        }}
        className="h-11 w-full rounded-full border border-line bg-surface-1 pl-12 pr-4 text-[15px] text-white placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/40"
      />
      {show && (
        <ul
          id={`${id}-list`}
          role="listbox"
          aria-label="Search results"
          className="absolute left-0 right-0 top-full z-40 mt-2 max-h-[70vh] overflow-y-auto rounded-input border border-line bg-surface-2 p-1.5 shadow-card"
        >
          {res.isFetching && !results.length && (
            <li className="px-3 py-2 text-sm text-muted">Searching…</li>
          )}
          {!res.isFetching && !results.length && (
            <li className="px-3 py-2 text-sm text-muted">No matches for “{q}”.</li>
          )}
          {results.map((r, i) => (
            <li
              key={r.key}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => go(r)}
              onMouseEnter={() => setActive(i)}
              className={cn(
                'flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2',
                i === active && 'bg-white/5',
              )}
            >
              <r.icon className="h-5 w-5 shrink-0 text-primary" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{r.title}</span>
                <span className="block truncate text-sm text-muted">{r.sub}</span>
              </span>
              {r.status && <StatusBadge status={r.status} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

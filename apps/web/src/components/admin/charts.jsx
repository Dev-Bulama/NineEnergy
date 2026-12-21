import { useId, useState } from 'react';
import { cn } from '../../lib/cn.js';

/**
 * Categorical slots for the dark surface (validated: lightness band, chroma, CVD and
 * normal-vision separation, 3:1 contrast on #0E0E0E/#141414). Colour follows the entity,
 * never its rank, so a category keeps its colour whatever the period.
 */
export const SERIES = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23'];
const CATEGORY_SLOT = {
  airtime: 0,
  data: 1,
  'electricity-bill': 2,
  'tv-subscription': 3,
  education: 4,
  others: 5,
};
export const categoryColor = (slug, i = 5) => SERIES[CATEGORY_SLOT[slug] ?? Math.min(i, 5)];

/** Compact money axis labels: ₦15M, ₦250k. Values are kobo. */
export function compactNaira(kobo) {
  const n = kobo / 100;
  const fmt = (v, s) => `₦${Number(v.toFixed(v < 10 ? 1 : 0)).toLocaleString('en-NG')}${s}`;
  if (n >= 1e9) return fmt(n / 1e9, 'B');
  if (n >= 1e6) return fmt(n / 1e6, 'M');
  if (n >= 1e3) return fmt(n / 1e3, 'k');
  return `₦${Math.round(n)}`;
}

function niceMax(v) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const f = v / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}

function TableToggle({ shown, onToggle, id }) {
  return (
    <button
      type="button"
      aria-expanded={shown}
      aria-controls={id}
      onClick={onToggle}
      className="text-sm font-medium text-primary hover:underline"
    >
      {shown ? 'Show chart' : 'View as table'}
    </button>
  );
}

/**
 * Grouped bars: current period (brand yellow) beside the previous period (recessive grey),
 * one group per category. One axis, rounded data ends, 2px gap, hover tooltip per group.
 */
export function GroupedBars({ data, format, labels = ['Current period', 'Previous period'] }) {
  const [hover, setHover] = useState(null);
  const [table, setTable] = useState(false);
  const tid = useId();
  const W = 640;
  const H = 260;
  const pad = { l: 56, r: 8, t: 12, b: 34 };
  const max = niceMax(Math.max(1, ...data.flatMap((d) => [d.current, d.previous])));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const gw = iw / Math.max(1, data.length);
  const bw = Math.min(28, (gw - 18) / 2);
  const y = (v) => pad.t + ih - (v / max) * ih;
  const bar = (x, v, fill, key) => {
    const h = Math.max(0, (v / max) * ih);
    if (h <= 0) return null;
    const r = Math.min(4, h, bw / 2);
    const top = y(v);
    const bottom = pad.t + ih;
    // Rounded top corners, square at the baseline.
    const d = `M${x},${bottom} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${bottom} Z`;
    return <path key={key} d={d} fill={fill} />;
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ul className="flex flex-wrap gap-4 text-sm text-white/85" aria-label="Legend">
          <li className="flex items-center gap-2">
            <span aria-hidden className="h-2.5 w-2.5 rounded-full bg-primary" /> {labels[0]}
          </li>
          <li className="flex items-center gap-2">
            <span aria-hidden className="h-2.5 w-2.5 rounded-full bg-[#6b6b6b]" /> {labels[1]}
          </li>
        </ul>
        <TableToggle shown={table} onToggle={() => setTable((t) => !t)} id={tid} />
      </div>
      {table ? (
        <div id={tid} className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-muted">
              <tr>
                <th className="py-2 font-medium">Service</th>
                <th className="py-2 text-right font-medium">{labels[0]}</th>
                <th className="py-2 text-right font-medium">{labels[1]}</th>
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.name} className="border-t border-line/60">
                  <td className="py-2">{d.name}</td>
                  <td className="py-2 text-right tabular-nums">{format(d.current)}</td>
                  <td className="py-2 text-right tabular-nums">{format(d.previous)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div id={tid} className="relative">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="h-auto w-full"
            role="img"
            aria-label={`Sales by service, ${labels[0].toLowerCase()} against ${labels[1].toLowerCase()}`}
          >
            {ticks.map((t) => (
              <g key={t}>
                <line
                  x1={pad.l}
                  x2={W - pad.r}
                  y1={y(t)}
                  y2={y(t)}
                  stroke="#262626"
                  strokeWidth="1"
                />
                <text
                  x={pad.l - 8}
                  y={y(t)}
                  dy="0.32em"
                  textAnchor="end"
                  className="fill-[#a3a3a3] text-[12px]"
                >
                  {compactNaira(t)}
                </text>
              </g>
            ))}
            {data.map((d, i) => {
              const gx = pad.l + i * gw;
              const x0 = gx + (gw - (bw * 2 + 2)) / 2;
              return (
                <g key={d.name}>
                  {/* Hit target: the whole group column, bigger than the bars. */}
                  <rect
                    x={gx}
                    y={pad.t}
                    width={gw}
                    height={ih}
                    fill={hover === i ? 'rgba(255,255,255,0.04)' : 'transparent'}
                    onMouseEnter={() => setHover(i)}
                    onMouseLeave={() => setHover(null)}
                  />
                  <g pointerEvents="none">
                    {bar(x0, d.current, '#FBBC04', 'c')}
                    {bar(x0 + bw + 2, d.previous, '#6b6b6b', 'p')}
                  </g>
                  <text
                    x={gx + gw / 2}
                    y={H - 12}
                    textAnchor="middle"
                    className="fill-[#d4d4d4] text-[12px]"
                  >
                    {d.name.length > 12 ? `${d.name.slice(0, 11)}…` : d.name}
                  </text>
                </g>
              );
            })}
          </svg>
          {hover != null && data[hover] && (
            <div
              role="tooltip"
              className="pointer-events-none absolute top-2 z-10 min-w-[11rem] -translate-x-1/2 rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm shadow-card"
              style={{
                left: `${Math.min(85, Math.max(15, ((pad.l + (hover + 0.5) * gw) / W) * 100))}%`,
              }}
            >
              <p className="font-semibold">{data[hover].name}</p>
              <p className="flex justify-between gap-4">
                <span className="text-muted">{labels[0]}</span>
                <span className="tabular-nums">{format(data[hover].current)}</span>
              </p>
              <p className="flex justify-between gap-4">
                <span className="text-muted">{labels[1]}</span>
                <span className="tabular-nums">{format(data[hover].previous)}</span>
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Part-to-whole donut (mockup 08) with a labelled legend that carries every figure, so
 * identity never relies on colour alone. 2px surface gaps between segments.
 */
export function Donut({ data, format, centerLabel }) {
  const [hover, setHover] = useState(null);
  const total = data.reduce((s, d) => s + d.value, 0);
  const R = 80;
  const r = 56;
  const C = 100;
  let a0 = -Math.PI / 2;
  const gap = data.length > 1 ? 0.025 : 0;
  const arcs = data.map((d, i) => {
    const sweep = total ? (d.value / total) * Math.PI * 2 : 0;
    const s = a0 + gap / 2;
    const e = a0 + sweep - gap / 2;
    a0 += sweep;
    if (e <= s) return null;
    const large = e - s > Math.PI ? 1 : 0;
    const p = (rad, a) => `${C + rad * Math.cos(a)},${C + rad * Math.sin(a)}`;
    const path =
      data.length === 1
        ? `M${C - R},${C} A${R},${R} 0 1 1 ${C + R},${C} A${R},${R} 0 1 1 ${C - R},${C} M${C - r},${C} A${r},${r} 0 1 0 ${C + r},${C} A${r},${r} 0 1 0 ${C - r},${C} Z`
        : `M${p(R, s)} A${R},${R} 0 ${large} 1 ${p(R, e)} L${p(r, e)} A${r},${r} 0 ${large} 0 ${p(r, s)} Z`;
    return { ...d, i, path };
  });
  const focus = hover != null ? data[hover] : data[0];
  return (
    <div className="flex flex-col items-center gap-6">
      <div className="relative w-48 shrink-0">
        <svg viewBox="0 0 200 200" className="h-auto w-full" aria-hidden="true">
          {arcs.map(
            (a) =>
              a && (
                <path
                  key={a.key}
                  d={a.path}
                  fill={a.color}
                  fillRule="evenodd"
                  opacity={hover == null || hover === a.i ? 1 : 0.35}
                  onMouseEnter={() => setHover(a.i)}
                  onMouseLeave={() => setHover(null)}
                />
              ),
          )}
        </svg>
        {focus && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
            <div>
              <p className="font-heading text-2xl font-bold tabular-nums">{focus.share}%</p>
              <p className="max-w-[6.5rem] truncate text-xs text-white/85">
                {centerLabel ? centerLabel(focus) : focus.name}
              </p>
            </div>
          </div>
        )}
      </div>
      <ul className="w-full min-w-0 space-y-2.5" aria-label="Share of sales by service">
        {data.map((d, i) => (
          <li
            key={d.key}
            className={cn(
              'flex items-center gap-3 rounded-lg px-2 py-1 text-[15px]',
              hover === i && 'bg-white/5',
            )}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
          >
            <span
              aria-hidden
              className="h-3 w-3 shrink-0 rounded-full"
              style={{ backgroundColor: d.color }}
            />
            <span className="min-w-0 flex-1 truncate">{d.name}</span>
            <span className="text-sm text-muted tabular-nums">{format(d.value)}</span>
            <span className="w-14 text-right font-semibold tabular-nums">{d.share}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Bars over periods or categories, stacked when there are several series (e.g. card vs
 * bank transfer). Colours come from SERIES in fixed order; 2px surface gap between stacked
 * segments; rounded data end at the top; hover tooltip per column. The report tables under
 * the chart are its table view.
 * data: [{ label, values: { [seriesKey]: number } }], series: [{ key, label }]
 */
export function StackedBars({ data, series, format, ariaLabel }) {
  const [hover, setHover] = useState(null);
  const W = 720;
  const H = 240;
  const pad = { l: 60, r: 8, t: 12, b: 30 };
  const totals = data.map((d) => series.reduce((s, x) => s + Math.max(0, d.values[x.key] || 0), 0));
  const max = niceMax(Math.max(1, ...totals));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const cw = iw / Math.max(1, data.length);
  const bw = Math.max(2, Math.min(36, cw - (cw > 8 ? 4 : 1)));
  const y = (v) => pad.t + ih - (v / max) * ih;
  const every = Math.ceil(data.length / 10); // at most ~10 x labels
  const short = (s) =>
    /^\d{4}-\d{2}-\d{2}$/.test(s) ? s.slice(5) : s.length > 12 ? `${s.slice(0, 11)}…` : s;
  return (
    <div className="space-y-3">
      {series.length > 1 && (
        <ul className="flex flex-wrap gap-4 text-sm text-white/85" aria-label="Legend">
          {series.map((s, i) => (
            <li key={s.key} className="flex items-center gap-2">
              <span
                aria-hidden
                className="h-2.5 w-2.5 rounded-full"
                style={{ background: SERIES[i] }}
              />
              {s.label}
            </li>
          ))}
        </ul>
      )}
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={ariaLabel}>
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={pad.l}
                x2={W - pad.r}
                y1={y(t)}
                y2={y(t)}
                stroke="#262626"
                strokeWidth="1"
              />
              <text
                x={pad.l - 8}
                y={y(t)}
                dy="0.32em"
                textAnchor="end"
                className="fill-[#a3a3a3] text-[12px]"
              >
                {format(t, true)}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const x = pad.l + i * cw + (cw - bw) / 2;
            let base = 0;
            const segs = series.map((s, si) => {
              const v = Math.max(0, d.values[s.key] || 0);
              const top = base + v;
              const seg = { si, y0: y(base), y1: y(top), v };
              base = top;
              return seg;
            });
            const last = [...segs].reverse().find((s) => s.v > 0);
            return (
              <g key={`${d.label}-${i}`}>
                <rect
                  x={pad.l + i * cw}
                  y={pad.t}
                  width={cw}
                  height={ih}
                  fill={hover === i ? 'rgba(255,255,255,0.04)' : 'transparent'}
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                />
                <g pointerEvents="none">
                  {segs.map((s) => {
                    if (s.v <= 0) return null;
                    // 2px surface gap above every segment except the topmost.
                    const gap = s === last ? 0 : Math.min(2, (s.y0 - s.y1) / 2);
                    const top = s.y1 + gap;
                    const h = s.y0 - top;
                    if (h <= 0) return null;
                    if (s !== last)
                      return (
                        <rect key={s.si} x={x} y={top} width={bw} height={h} fill={SERIES[s.si]} />
                      );
                    const r = Math.min(4, h, bw / 2);
                    const dPath = `M${x},${s.y0} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${s.y0} Z`;
                    return <path key={s.si} d={dPath} fill={SERIES[s.si]} />;
                  })}
                </g>
                {i % every === 0 && (
                  <text
                    x={pad.l + i * cw + cw / 2}
                    y={H - 10}
                    textAnchor="middle"
                    className="fill-[#d4d4d4] text-[12px]"
                  >
                    {short(d.label)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        {hover != null && data[hover] && (
          <div
            role="tooltip"
            className="pointer-events-none absolute top-2 z-10 min-w-[11rem] -translate-x-1/2 rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm shadow-card"
            style={{
              left: `${Math.min(85, Math.max(15, ((pad.l + (hover + 0.5) * cw) / W) * 100))}%`,
            }}
          >
            <p className="font-semibold">{data[hover].label}</p>
            {series.map((s, si) => (
              <p key={s.key} className="flex items-center justify-between gap-4">
                <span className="flex items-center gap-2 text-muted">
                  {series.length > 1 && (
                    <span
                      aria-hidden
                      className="h-2 w-2 rounded-full"
                      style={{ background: SERIES[si] }}
                    />
                  )}
                  {s.label}
                </span>
                <span className="tabular-nums">{format(data[hover].values[s.key] || 0)}</span>
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

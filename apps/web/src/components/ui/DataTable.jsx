import { cn } from '../../lib/cn.js';
import { Skeleton } from './Skeleton.jsx';
import { EmptyState } from './EmptyState.jsx';

/**
 * Responsive data table. On small screens each row becomes a stacked card
 * (label/value pairs), so wide tables never cause horizontal page scroll.
 *
 * columns: [{ key, header, render?(row), align?: 'left'|'right'|'center', hideOnMobile?, primary? }]
 */
export function DataTable({
  columns,
  rows = [],
  rowKey = 'id',
  loading = false,
  skeletonRows = 5,
  caption,
  empty = { title: 'Nothing here yet', description: 'Records will appear here.' },
  onRowClick,
  className,
  // Wide tables (many columns or row actions) switch to cards below `lg` instead of `md`.
  wide = false,
}) {
  const cell = (col, row) => (col.render ? col.render(row) : row[col.key]);
  const align = (a) =>
    a === 'right' ? 'text-right' : a === 'center' ? 'text-center' : 'text-left';

  if (!loading && rows.length === 0) {
    return <EmptyState {...empty} className={className} />;
  }

  return (
    <div className={className} aria-busy={loading || undefined}>
      {/* Desktop / tablet. Scrolls sideways inside itself (never the page) when the sidebar
          leaves too little room; focusable so keyboard users can scroll it too. */}
      <div
        role="group"
        aria-label={`${caption || 'Table'} (scrolls sideways if needed)`}
        tabIndex={0}
        className={cn(
          'hidden overflow-x-auto rounded-input outline-none focus-visible:ring-2 focus-visible:ring-primary',
          wide ? 'lg:block' : 'md:block',
        )}
      >
        <table className="w-full border-collapse text-[15px]">
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead>
            <tr className="border-b border-line">
              {columns.map((c) => (
                <th
                  key={c.key}
                  scope="col"
                  className={cn(
                    'whitespace-nowrap px-4 py-3 font-medium text-white/90',
                    align(c.align),
                  )}
                >
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading
              ? Array.from({ length: skeletonRows }, (_, i) => (
                  <tr key={i} className="border-b border-line/60">
                    {columns.map((c) => (
                      <td key={c.key} className="px-4 py-3">
                        <Skeleton className="h-4 w-full max-w-[8rem]" />
                      </td>
                    ))}
                  </tr>
                ))
              : rows.map((row) => (
                  <tr
                    key={row[rowKey]}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    className={cn(
                      'border-b border-line/60 last:border-0',
                      onRowClick && 'cursor-pointer hover:bg-white/[0.03]',
                    )}
                  >
                    {columns.map((c) => (
                      <td key={c.key} className={cn('px-4 py-3', align(c.align))}>
                        {cell(c, row)}
                      </td>
                    ))}
                  </tr>
                ))}
          </tbody>
        </table>
      </div>

      {/* Mobile: stacked cards */}
      <ul className={cn('flex flex-col gap-3', wide ? 'lg:hidden' : 'md:hidden')}>
        {loading
          ? Array.from({ length: Math.min(skeletonRows, 3) }, (_, i) => (
              <li key={i} className="rounded-card border border-line bg-surface-2 p-4">
                <Skeleton className="mb-2 h-4 w-1/2" />
                <Skeleton className="h-4 w-3/4" />
              </li>
            ))
          : rows.map((row) => (
              <li key={row[rowKey]} className="rounded-card border border-line bg-surface-2 p-4">
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
                  {columns
                    .filter((c) => !c.hideOnMobile)
                    .map((c) =>
                      c.primary ? (
                        // The row's main cell gets the full width, above the label/value pairs.
                        <div key={c.key} className="col-span-2 mb-1 min-w-0">
                          <dt className="sr-only">{c.header}</dt>
                          <dd className="min-w-0 text-[15px]">{cell(c, row)}</dd>
                        </div>
                      ) : (
                        <div key={c.key} className="contents">
                          <dt className="text-muted">{c.header}</dt>
                          <dd className="min-w-0 break-words text-right font-medium">
                            {cell(c, row)}
                          </dd>
                        </div>
                      ),
                    )}
                </dl>
              </li>
            ))}
      </ul>
    </div>
  );
}

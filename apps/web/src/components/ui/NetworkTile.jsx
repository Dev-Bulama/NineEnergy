import { cn } from '../../lib/cn.js';
import { SelectableTile, onRadioGroupKeyDown } from './SelectableTile.jsx';

/**
 * Mobile network / provider tile. Logos come from the catalogue (VTpass service images);
 * until one exists, a brand-coloured wordmark is shown.
 */
export function NetworkTile({
  name,
  logo,
  color = '#FBBC04',
  textColor = '#000',
  selected,
  onSelect,
  className,
  ...rest
}) {
  return (
    <SelectableTile
      selected={selected}
      onClick={() => onSelect?.(name)}
      aria-label={name}
      className={cn(
        'grid h-16 place-items-center overflow-visible p-1.5 sm:h-20 sm:p-2',
        className,
      )}
      {...rest}
    >
      {logo ? (
        <img src={logo} alt="" className="max-h-12 max-w-[80%] object-contain" />
      ) : (
        <span
          className="max-w-full truncate rounded-full px-1.5 py-0.5 font-heading text-[10px] font-extrabold uppercase tracking-tight min-[420px]:px-3 min-[420px]:py-1 min-[420px]:text-sm"
          style={{ backgroundColor: color, color: textColor }}
          aria-hidden
        >
          {name}
        </span>
      )}
    </SelectableTile>
  );
}

export function NetworkTileGroup({ label = 'Mobile Network', networks, value, onChange }) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      onKeyDown={onRadioGroupKeyDown}
      className="grid grid-cols-4 gap-3"
    >
      {networks.map((n, i) => (
        <NetworkTile
          key={n.name}
          {...n}
          selected={value === n.name}
          tabIndex={value === n.name || (!value && i === 0) ? 0 : -1}
          onSelect={onChange}
        />
      ))}
    </div>
  );
}

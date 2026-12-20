import { formatNaira } from '@nine/shared/money';
import { cn } from '../../lib/cn.js';
import { SelectableTile, onRadioGroupKeyDown } from './SelectableTile.jsx';

/** One amount option (₦100). `amount` in kobo, or pass children for "Other". */
export function AmountChip({ amount, selected, onSelect, className, children, ...rest }) {
  const label = children ?? formatNaira(amount).replace(/\.00$/, '');
  return (
    <SelectableTile
      selected={selected}
      tabIndex={selected ? 0 : -1}
      onClick={() => onSelect?.(amount)}
      className={cn('h-14 px-3 font-heading text-lg font-medium', className)}
      {...rest}
    >
      {label}
    </SelectableTile>
  );
}

/** Radio group of amount chips with an optional "Other" chip. Amounts in kobo. */
export function AmountChipGroup({
  label = 'Select Amount',
  amounts,
  value,
  onChange,
  allowOther = true,
  otherSelected,
  onOther,
}) {
  const anySelected = otherSelected || amounts.includes(value);
  return (
    <div
      role="radiogroup"
      aria-label={label}
      onKeyDown={onRadioGroupKeyDown}
      className="grid grid-cols-3 gap-3 sm:grid-cols-4"
    >
      {amounts.map((a, i) => (
        <AmountChip
          key={a}
          amount={a}
          selected={!otherSelected && value === a}
          tabIndex={(!otherSelected && value === a) || (!anySelected && i === 0) ? 0 : -1}
          onSelect={onChange}
        />
      ))}
      {allowOther && (
        <AmountChip
          selected={!!otherSelected}
          tabIndex={otherSelected ? 0 : -1}
          onSelect={() => onOther?.()}
        >
          Other
        </AmountChip>
      )}
    </div>
  );
}

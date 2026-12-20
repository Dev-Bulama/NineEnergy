import { forwardRef } from 'react';
import { cn } from '../../lib/cn.js';
import { Spinner } from './Spinner.jsx';

const VARIANTS = {
  primary:
    'bg-primary text-black shadow-glow hover:bg-primary-hover active:bg-primary-pressed disabled:shadow-none',
  outline:
    'border-2 border-primary text-primary bg-transparent hover:bg-primary/10 active:bg-primary/20',
  secondary:
    'bg-surface-2 text-white border border-line hover:bg-surface-3 hover:border-line-strong',
  ghost: 'text-white hover:bg-white/5',
  danger: 'bg-danger-strong text-white hover:bg-red-700',
  link: 'text-primary underline-offset-4 hover:underline px-0',
};

const SIZES = {
  sm: 'h-9 px-4 text-sm gap-1.5',
  md: 'h-11 px-6 text-[15px] gap-2',
  lg: 'h-14 px-8 text-lg gap-2.5',
  icon: 'h-11 w-11 p-0',
};

/**
 * Brand button. Pill shaped. `as` renders another element (e.g. react-router Link or 'a').
 * While `loading`, it is disabled and announces progress, which prevents double submits.
 */
export const Button = forwardRef(function Button(
  {
    as: Comp = 'button',
    variant = 'primary',
    size = 'md',
    loading = false,
    disabled = false,
    fullWidth = false,
    leftIcon: LeftIcon,
    rightIcon: RightIcon,
    className,
    children,
    type,
    ...rest
  },
  ref,
) {
  const isButton = Comp === 'button';
  const inactive = disabled || loading;
  return (
    <Comp
      ref={ref}
      type={isButton ? type || 'button' : undefined}
      disabled={isButton ? inactive : undefined}
      aria-disabled={!isButton && inactive ? true : undefined}
      aria-busy={loading || undefined}
      className={cn(
        'inline-flex select-none items-center justify-center whitespace-nowrap rounded-full font-heading font-semibold transition-colors duration-150',
        'disabled:cursor-not-allowed disabled:opacity-50',
        VARIANTS[variant],
        variant !== 'link' && SIZES[size],
        fullWidth && 'w-full',
        className,
      )}
      {...rest}
    >
      {loading ? (
        <Spinner label="Please wait" />
      ) : (
        LeftIcon && <LeftIcon className="h-[1.15em] w-[1.15em]" aria-hidden />
      )}
      {children}
      {!loading && RightIcon && <RightIcon className="h-[1.15em] w-[1.15em]" aria-hidden />}
    </Comp>
  );
});

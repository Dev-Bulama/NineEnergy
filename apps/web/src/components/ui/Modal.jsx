import { useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cn } from '../../lib/cn.js';
import { useDialog } from './useDialog.js';

/**
 * Accessible modal dialog (centred on desktop, bottom sheet on mobile).
 * Used for pop-up flyers, PIN entry, confirmations.
 */
export function Modal({
  open,
  onClose,
  title,
  description,
  size = 'md',
  dismissible = true,
  hideTitle = false,
  footer,
  className,
  children,
}) {
  const panelRef = useRef(null);
  const titleId = useId();
  const descId = useId();
  useDialog(open, dismissible ? onClose : undefined, panelRef);
  if (!open) return null;

  const widths = { sm: 'sm:max-w-sm', md: 'sm:max-w-lg', lg: 'sm:max-w-2xl' };
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
      <div
        aria-hidden
        className="absolute inset-0 animate-fade-in bg-black/75 backdrop-blur-sm"
        onClick={dismissible ? onClose : undefined}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        tabIndex={-1}
        className={cn(
          'relative max-h-[92vh] w-full animate-slide-up overflow-y-auto rounded-t-3xl border border-line bg-surface-1 p-6 shadow-card sm:animate-pop-in sm:rounded-card',
          widths[size],
          className,
        )}
      >
        <div className={cn('mb-4 flex items-start justify-between gap-4', hideTitle && 'sr-only')}>
          <div>
            <h2 id={titleId} className="font-heading text-xl font-semibold">
              {title}
            </h2>
            {description && (
              <p id={descId} className="mt-1 text-sm text-muted">
                {description}
              </p>
            )}
          </div>
        </div>
        {dismissible && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="absolute right-4 top-4 rounded-full p-1.5 text-muted hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        )}
        {children}
        {footer && (
          <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

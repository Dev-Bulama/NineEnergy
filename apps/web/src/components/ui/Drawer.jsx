import { useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cn } from '../../lib/cn.js';
import { useDialog } from './useDialog.js';

/** Side drawer (mobile/tablet navigation, filters). */
export function Drawer({
  open,
  onClose,
  title,
  side = 'left',
  width = 'w-[300px]',
  className,
  children,
}) {
  const panelRef = useRef(null);
  const titleId = useId();
  useDialog(open, onClose, panelRef);
  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-50">
      <div aria-hidden className="absolute inset-0 animate-fade-in bg-black/70" onClick={onClose} />
      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cn(
          'absolute inset-y-0 flex max-w-[85vw] flex-col overflow-y-auto border-line bg-bg p-5 shadow-card',
          side === 'left'
            ? 'left-0 animate-slide-in-left border-r'
            : 'right-0 animate-slide-in-right border-l',
          width,
          className,
        )}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 id={titleId} className="font-heading text-lg font-semibold">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close menu"
            className="rounded-full p-1.5 text-muted hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
        {children}
      </aside>
    </div>,
    document.body,
  );
}

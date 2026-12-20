import { Inbox } from 'lucide-react';
import { cn } from '../../lib/cn.js';

export function EmptyState({ icon: Icon = Inbox, title, description, action, className }) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-3 px-6 py-10 text-center',
        className,
      )}
    >
      <span className="grid h-16 w-16 place-items-center rounded-full bg-primary/10">
        <Icon className="h-8 w-8 text-primary" aria-hidden />
      </span>
      <h3 className="font-heading text-lg font-semibold">{title}</h3>
      {description && <p className="max-w-sm text-sm text-muted">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

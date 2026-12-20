import { WifiOff } from 'lucide-react';
import { Button, EmptyState } from '../ui/index.js';

export default function ErrorState({
  onRetry,
  title = 'We couldn’t load this page',
  description = 'Check your connection and try again.',
}) {
  return (
    <div className="mx-auto max-w-xl px-4 py-16">
      <EmptyState
        icon={WifiOff}
        title={title}
        description={description}
        action={onRetry && <Button onClick={() => onRetry()}>Try again</Button>}
      />
    </div>
  );
}

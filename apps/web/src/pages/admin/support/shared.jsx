import { Clock, AlertTriangle } from 'lucide-react';
import { Badge } from '../../../components/ui/index.js';

export const TICKET_STATUS = {
  open: ['Open', 'info'],
  awaiting_support: ['Waiting on us', 'warning'],
  awaiting_customer: ['Waiting on customer', 'neutral'],
  resolved: ['Resolved', 'success'],
  closed: ['Closed', 'neutral'],
};
export const CATEGORIES = {
  transaction: 'Transaction',
  wallet: 'Wallet',
  account: 'Account',
  kyc: 'Verification',
  other: 'Other',
};

export function TicketStatusBadge({ status }) {
  const [label, tone] = TICKET_STATUS[status] || [status, 'neutral'];
  return <Badge tone={tone}>{label}</Badge>;
}

const PRIORITY = {
  high: ['High', 'danger'],
  normal: ['Normal', 'neutral'],
  low: ['Low', 'neutral'],
};
export function PriorityBadge({ priority }) {
  const [label, tone] = PRIORITY[priority] || [priority, 'neutral'];
  return (
    <Badge tone={tone} dot={priority === 'high'}>
      {label}
    </Badge>
  );
}

const dur = (mins) => {
  const m = Math.abs(mins);
  if (m < 60) return `${m}m`;
  if (m < 48 * 60) return `${Math.round(m / 60)}h`;
  return `${Math.round(m / 1440)}d`;
};

/** "Overdue 3h" (danger) or "Due in 45m" (warning under an hour). Icon + text, never colour alone. */
export function SlaBadge({ sla }) {
  if (sla.breached)
    return (
      <Badge tone="danger" className="whitespace-nowrap">
        <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
        Overdue {dur(sla.minutesLeft)}
      </Badge>
    );
  return (
    <Badge tone={sla.minutesLeft < 60 ? 'warning' : 'neutral'} className="whitespace-nowrap">
      <Clock className="h-3.5 w-3.5" aria-hidden />
      Due in {dur(sla.minutesLeft)}
    </Badge>
  );
}

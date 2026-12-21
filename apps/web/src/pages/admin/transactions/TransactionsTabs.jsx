import { NavTabs } from '../../../components/admin/kit.jsx';
import { useCan } from '../../../components/admin/AdminGate.jsx';
import { usePendingRefunds } from '../vtpass/RefundApprovals.jsx';

/** All transactions | Refund approvals (maker-checker queue). */
export function TransactionsTabs() {
  const can = useCan();
  const manage = can('transactions.manage');
  const pending = usePendingRefunds({ enabled: manage });
  if (!manage) return null;
  return (
    <NavTabs
      label="Transaction sections"
      tabs={[
        { to: '/admin/transactions', end: true, label: 'All transactions' },
        {
          to: '/admin/transactions/refunds',
          label: 'Refund approvals',
          count: pending.data?.total,
        },
      ]}
    />
  );
}

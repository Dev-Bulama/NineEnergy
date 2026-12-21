import { AdminPage } from '../../../components/admin/kit.jsx';
import { useCan, NoPermission } from '../../../components/admin/AdminGate.jsx';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';
import RefundApprovals from '../vtpass/RefundApprovals.jsx';
import { TransactionsTabs } from './TransactionsTabs.jsx';

export default function RefundQueue() {
  useDocumentMeta('Refund approvals | Admin');
  const can = useCan();
  if (!can('transactions.manage')) return <NoPermission />;
  return (
    <AdminPage
      title="Transactions"
      description="Refunds need a second staff member with approval rights. You can’t approve your own request."
    >
      <TransactionsTabs />
      <RefundApprovals />
    </AdminPage>
  );
}

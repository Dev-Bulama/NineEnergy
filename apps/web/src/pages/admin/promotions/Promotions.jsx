import { useSearchParams } from 'react-router-dom';
import { AdminPage, Tabs } from '../../../components/admin/kit.jsx';
import { useCan, NoPermission } from '../../../components/admin/AdminGate.jsx';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';
import PromoCodes from './PromoCodes.jsx';
import CashbackRules from './CashbackRules.jsx';
import Referrals from './Referrals.jsx';

const TABS = [
  { value: 'codes', label: 'Promo codes' },
  { value: 'cashback', label: 'Cashback' },
  { value: 'referrals', label: 'Referrals' },
];

export default function Promotions() {
  useDocumentMeta('Promotions | Admin');
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.value === params.get('tab')) ? params.get('tab') : 'codes';
  if (!can('promotions.manage')) return <NoPermission />;
  return (
    <AdminPage
      title="Promotions"
      description="Promo codes, cashback and the referral programme. Discounts come out of revenue; cashback and referral bonuses are paid from the promotions account."
    >
      <Tabs
        label="Promotion types"
        value={tab}
        onChange={(v) => setParams(v === 'codes' ? {} : { tab: v })}
        tabs={TABS}
      />
      <div role="tabpanel" aria-label={TABS.find((t) => t.value === tab).label}>
        {tab === 'codes' && <PromoCodes />}
        {tab === 'cashback' && <CashbackRules />}
        {tab === 'referrals' && <Referrals />}
      </div>
    </AdminPage>
  );
}

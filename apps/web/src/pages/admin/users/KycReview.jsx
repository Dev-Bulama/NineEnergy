import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, X } from 'lucide-react';
import {
  Card,
  Button,
  StatusBadge,
  Callout,
  Skeleton,
  EmptyState,
  useToast,
} from '../../../components/ui/index.js';
import { AdminPage, ActionModal, Tabs, Pagination } from '../../../components/admin/kit.jsx';
import { useCan, NoPermission } from '../../../components/admin/AdminGate.jsx';
import { api } from '../../../lib/api.js';
import { formatLagos } from '../../../lib/wallet.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';
import { UsersTabs, kycQueueKey } from './UsersTabs.jsx';
import { KycDocuments } from './UserDetail.jsx';

const ID_LABEL = {
  bvn: 'BVN',
  nin: 'NIN',
  passport: 'Passport',
  drivers_licence: 'Driver’s licence',
  voters_card: 'Voter’s card',
  nin_slip: 'NIN slip',
};

export default function KycReview() {
  useDocumentMeta('KYC review | Admin');
  const can = useCan();
  const qc = useQueryClient();
  const toast = useToast();
  const [status, setStatus] = useState('pending');
  const [page, setPage] = useState(1);
  const [action, setAction] = useState(null);
  const q = useQuery({
    queryKey: [...kycQueueKey, status, page],
    queryFn: () => api(`/admin/kyc?status=${status}&page=${page}`),
    placeholderData: (p) => p,
    enabled: can('kyc.review'),
  });
  if (!can('kyc.review')) return <NoPermission />;

  const decide = (k, approve) =>
    setAction({
      title: approve ? `Approve Tier ${k.tier} for ${k.user.name}?` : 'Reject this submission?',
      body: approve
        ? 'Check the name, address and ID document match before approving. The customer moves to the higher limit straight away.'
        : 'The customer sees your reason and can upload new documents.',
      cta: approve ? 'Approve' : 'Reject',
      tone: approve ? undefined : 'danger',
      reason: approve ? 'optional' : 'required',
      reasonLabel: approve ? 'Note (optional)' : 'Reason shown to the customer',
      run: (note) =>
        api(`/admin/kyc/${k.id}/decision`, {
          method: 'POST',
          body: { approve, note: note || undefined },
        }),
      done: approve
        ? 'Approved. The customer has been told.'
        : 'Rejected. The customer has been told.',
    });

  const items = q.data?.items || [];
  return (
    <AdminPage title="Users" description="Review address and ID documents for Tier 3.">
      <UsersTabs />
      <Tabs
        label="Submission status"
        value={status}
        onChange={(v) => {
          setStatus(v);
          setPage(1);
        }}
        tabs={[
          { value: 'pending', label: 'Waiting' },
          { value: 'verified', label: 'Approved' },
          { value: 'rejected', label: 'Rejected' },
          { value: 'all', label: 'All' },
        ]}
      />
      {q.isError && <Callout tone="danger">{q.error.message}</Callout>}
      {q.isPending ? (
        <Skeleton className="h-48" />
      ) : !items.length ? (
        <EmptyState
          title={status === 'pending' ? 'Nothing to review' : 'No submissions'}
          description={
            status === 'pending'
              ? 'New Tier 3 submissions will appear here.'
              : 'Try another status.'
          }
        />
      ) : (
        <ul className="grid gap-4 xl:grid-cols-2">
          {items.map((k) => (
            <li key={k.id}>
              <Card className="flex h-full flex-col gap-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Link
                      to={`/admin/users/${k.user.id}`}
                      className="font-heading text-lg font-semibold hover:text-primary"
                    >
                      {k.user.name}
                    </Link>
                    <p className="truncate text-sm text-muted">{k.user.email}</p>
                  </div>
                  <StatusBadge status={k.status} />
                </div>
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[15px]">
                  <dt className="text-muted">Requested</dt>
                  <dd>
                    Tier {k.tier} (now Tier {k.user.kycTier})
                  </dd>
                  <dt className="text-muted">ID</dt>
                  <dd>
                    {ID_LABEL[k.idType] || k.idType}
                    {k.last4 ? ` ending ${k.last4}` : ''}
                  </dd>
                  {k.address && (
                    <>
                      <dt className="text-muted">Address</dt>
                      <dd className="break-words">{k.address}</dd>
                    </>
                  )}
                  <dt className="text-muted">Submitted</dt>
                  <dd>{formatLagos(k.createdAt)}</dd>
                  {k.reviewedBy && (
                    <>
                      <dt className="text-muted">Reviewed</dt>
                      <dd>
                        {k.reviewedBy}
                        {k.reviewNote ? ` · “${k.reviewNote}”` : ''}
                      </dd>
                    </>
                  )}
                </dl>
                {k.documents.length ? (
                  <KycDocuments documents={k.documents} />
                ) : (
                  <p className="text-sm text-muted">No documents attached.</p>
                )}
                {k.status === 'pending' && (
                  <div className="mt-auto flex flex-wrap gap-2 pt-2">
                    <Button size="sm" onClick={() => decide(k, true)}>
                      <Check className="h-4 w-4" aria-hidden /> Approve
                    </Button>
                    <Button size="sm" variant="danger" onClick={() => decide(k, false)}>
                      <X className="h-4 w-4" aria-hidden /> Reject
                    </Button>
                  </div>
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}
      {q.data && <Pagination {...q.data} page={page} onPage={setPage} />}
      <ActionModal
        action={action}
        onClose={() => setAction(null)}
        onDone={(_, a) => {
          toast.success(a.done);
          qc.invalidateQueries({ queryKey: kycQueueKey });
        }}
      />
    </AdminPage>
  );
}

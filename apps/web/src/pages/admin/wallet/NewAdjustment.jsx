import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search, X } from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import { Button, Input, Select, Modal, Callout } from '../../../components/ui/index.js';
import { TextArea, useDebounced } from '../../../components/admin/kit.jsx';
import { api } from '../../../lib/api.js';
import { useSubmit } from '../../../lib/useSubmit.js';

/** Maker step for a manual wallet credit/debit. */
export default function NewAdjustment({ open, onClose, onCreated, presetUser }) {
  const [user, setUser] = useState(presetUser || null);
  const [q, setQ] = useState('');
  const search = useDebounced(q.trim(), 250);
  const [direction, setDirection] = useState('credit');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const found = useQuery({
    queryKey: ['admin', 'search', search],
    queryFn: () => api(`/admin/search?q=${encodeURIComponent(search)}`),
    enabled: open && !user && search.length >= 2,
  });
  const balance = useQuery({
    queryKey: ['admin', 'user', user?.id],
    queryFn: () => api(`/admin/users/${user.id}`),
    enabled: open && Boolean(user),
    retry: false,
  });
  const reset = () => {
    setUser(presetUser || null);
    setQ('');
    setDirection('credit');
    setAmount('');
    setReason('');
  };
  const close = () => {
    reset();
    onClose();
  };
  const kobo = Math.round(Number(amount) * 100);
  const submit = useSubmit(async () => {
    await api('/admin/wallet-adjustments', {
      method: 'POST',
      body: { userId: user.id, direction, amount: kobo, reason: reason.trim() },
    });
    onCreated?.();
    close();
  });
  const current = balance.data?.user.wallet.balance;
  const overdraw = direction === 'debit' && current != null && kobo > current;
  const valid = user && kobo > 0 && reason.trim().length >= 5 && !overdraw;
  return (
    <Modal
      open={open}
      onClose={() => !submit.pending && close()}
      title="New wallet adjustment"
      description="A different staff member with approval rights must approve it before any money moves."
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={submit.pending}>
            Cancel
          </Button>
          <Button onClick={() => submit.run()} loading={submit.pending} disabled={!valid}>
            Request {direction}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {submit.error && !Object.keys(submit.fields).length && (
          <Callout tone="danger">{submit.error.message}</Callout>
        )}
        {user ? (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 p-3">
            <span className="min-w-0">
              <span className="block truncate font-medium">{user.name}</span>
              <span className="block truncate text-sm text-muted">
                {user.email}
                {current != null && ` · balance ${formatNaira(current)}`}
              </span>
            </span>
            {!presetUser && (
              <Button
                size="icon"
                variant="ghost"
                aria-label="Choose a different customer"
                onClick={() => setUser(null)}
              >
                <X className="h-4 w-4" aria-hidden />
              </Button>
            )}
          </div>
        ) : (
          <div>
            <Input
              label="Customer"
              placeholder="Search by name, email or phone"
              leftIcon={Search}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              autoFocus
            />
            {found.data?.users.length ? (
              <ul className="mt-2 max-h-56 overflow-auto rounded-xl border border-line">
                {found.data.users.map((u) => (
                  <li key={u.id}>
                    <button
                      type="button"
                      onClick={() => setUser(u)}
                      className="block w-full px-4 py-2.5 text-left hover:bg-white/5 focus-visible:bg-white/5"
                    >
                      <span className="block font-medium">{u.name}</span>
                      <span className="block text-sm text-muted">{u.email}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              search.length >= 2 &&
              found.isFetched && <p className="mt-2 text-sm text-muted">No customers match.</p>
            )}
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Select
            label="Type"
            options={[
              { value: 'credit', label: 'Credit (add money)' },
              { value: 'debit', label: 'Debit (take money)' },
            ]}
            value={direction}
            onChange={(e) => setDirection(e.target.value)}
          />
          <Input
            label="Amount (₦)"
            type="number"
            inputMode="decimal"
            min="0"
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            error={
              submit.fields.amount ||
              (overdraw ? 'More than the wallet holds. Wallets can’t go negative.' : undefined)
            }
          />
        </div>
        <TextArea
          label="Reason"
          required
          hint="Seen by the approver and kept in the audit log. Be specific."
          value={reason}
          maxLength={255}
          onChange={(e) => setReason(e.target.value)}
          error={submit.fields.reason}
        />
      </div>
    </Modal>
  );
}

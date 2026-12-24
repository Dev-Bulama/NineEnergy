import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Callout, Input, Screen, T } from '../../components/ui';
import Select from '../../components/Select';
import { api } from '../../api/client';
import { useSubmit } from '../../lib/useSubmit';
import { SPACE } from '../../theme';

const CATEGORIES = [
  { value: 'transaction', label: 'A purchase' },
  { value: 'wallet', label: 'Wallet or funding' },
  { value: 'account', label: 'My account' },
  { value: 'kyc', label: 'Verification (KYC)' },
  { value: 'other', label: 'Something else' },
];

/** Open a ticket. From a receipt, the transaction reference comes filled in. */
export default function NewTicket({ route, navigation }) {
  const qc = useQueryClient();
  const ref = route.params?.transactionReference || '';
  const [form, setForm] = useState({
    category: ref ? 'transaction' : '',
    subject: ref ? `Problem with ${ref}` : '',
    transactionReference: ref,
    message: '',
  });
  const set = (k) => (v) => {
    setForm((f) => ({ ...f, [k]: v }));
    submit.clearField(k);
  };
  const submit = useSubmit(async () => {
    const missing = {};
    if (!form.category) missing.category = 'Choose what it’s about';
    if (form.subject.trim().length < 3) missing.subject = 'Add a short subject';
    if (form.message.trim().length < 10) missing.message = 'Tell us a little more (10+ characters)';
    if (Object.keys(missing).length) {
      const e = new Error('Please check the highlighted fields.');
      e.fields = missing;
      throw e;
    }
    const r = await api('/support/tickets', {
      method: 'POST',
      body: {
        category: form.category,
        subject: form.subject.trim(),
        message: form.message.trim(),
        transactionReference: form.transactionReference.trim() || undefined,
      },
    });
    qc.invalidateQueries({ queryKey: ['tickets'] });
    navigation.replace('Ticket', { reference: r.ticket.reference });
  });
  const f = submit.fields;
  return (
    <Screen edges={['left', 'right']}>
      <T variant="title">New ticket</T>
      <T variant="muted" style={{ marginTop: SPACE(1), marginBottom: SPACE(5) }}>
        Tell us what happened and we’ll get back to you here.
      </T>
      {submit.message && <Callout tone="danger">{submit.message}</Callout>}
      <Select
        label="What is it about?"
        required
        options={CATEGORIES}
        value={form.category}
        onChange={set('category')}
        error={f.category}
        testID="ticket-category"
      />
      <Input
        label="Subject"
        required
        value={form.subject}
        onChangeText={set('subject')}
        error={f.subject}
        maxLength={150}
        testID="ticket-subject"
      />
      {form.category === 'transaction' && (
        <Input
          label="Transaction reference (optional)"
          value={form.transactionReference}
          onChangeText={set('transactionReference')}
          error={f.transactionReference}
          autoCapitalize="characters"
          hint="It’s on the receipt."
        />
      )}
      <Input
        label="Message"
        required
        value={form.message}
        onChangeText={set('message')}
        error={f.message}
        multiline
        maxLength={5000}
        style={{ marginBottom: SPACE(5) }}
        testID="ticket-message"
      />
      <Button
        title="Send"
        loading={submit.pending}
        onPress={() => submit.run()}
        testID="ticket-send"
      />
    </Screen>
  );
}

import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Send } from '../../components/icons';
import { Button, Callout, Input, Loading, Screen, T } from '../../components/ui';
import { api } from '../../api/client';
import { shortDate } from '../../lib/format';
import { useSubmit } from '../../lib/useSubmit';
import { TICKET_STATUS } from './Support';
import { RADIUS, SPACE, useTheme } from '../../theme';

export default function Ticket({ route }) {
  const { colors } = useTheme();
  const qc = useQueryClient();
  const { reference } = route.params || {};
  const key = ['ticket', reference];
  const q = useQuery({
    queryKey: key,
    queryFn: () => api(`/support/tickets/${encodeURIComponent(reference)}`),
    refetchInterval: 30_000,
  });
  const [text, setText] = useState('');
  const update = (ticket) => {
    qc.setQueryData(key, { ticket });
    qc.invalidateQueries({ queryKey: ['tickets'] });
  };
  const reply = useSubmit(async () => {
    if (!text.trim()) return;
    const r = await api(`/support/tickets/${encodeURIComponent(reference)}/messages`, {
      method: 'POST',
      body: { message: text.trim() },
    });
    setText('');
    update(r.ticket);
  });
  const close = useSubmit(async () => {
    const r = await api(`/support/tickets/${encodeURIComponent(reference)}/close`, {
      method: 'POST',
    });
    update(r.ticket);
  });

  if (q.isPending) return <Loading />;
  if (q.isError)
    return (
      <Screen edges={['left', 'right']}>
        <Callout tone="danger">{q.error.message}</Callout>
      </Screen>
    );
  const k = q.data.ticket;
  const st = TICKET_STATUS[k.status] || { label: k.status, tone: 'subtle' };
  const closed = k.status === 'closed';
  return (
    <Screen edges={['left', 'right']} refreshing={q.isRefetching} onRefresh={q.refetch}>
      <T variant="heading" accessibilityRole="header">
        {k.subject}
      </T>
      <T variant="small" style={{ marginBottom: SPACE(4) }}>
        {`${k.reference} · `}
        <T variant="small" color={colors[st.tone] || colors.subtle} style={{ fontWeight: '700' }}>
          {st.label}
        </T>
      </T>
      {k.messages?.map((m) => (
        <View
          key={m.id || `${m.createdAt}-${m.body.slice(0, 10)}`}
          style={[
            styles.bubble,
            m.fromStaff
              ? {
                  alignSelf: 'flex-start',
                  backgroundColor: colors.surface1,
                  borderColor: colors.border,
                }
              : {
                  alignSelf: 'flex-end',
                  backgroundColor: colors.surface3,
                  borderColor: colors.primary,
                },
          ]}
        >
          <T variant="small" style={{ fontWeight: '700', marginBottom: 2 }}>
            {m.fromStaff ? m.author || 'Support team' : 'You'}
          </T>
          <T selectable>{m.body}</T>
          {m.attachments?.length > 0 && (
            <T variant="small" style={{ marginTop: SPACE(1) }}>
              {`${m.attachments.length} attachment${m.attachments.length > 1 ? 's' : ''} — open on the website to view`}
            </T>
          )}
          <T variant="small" style={{ marginTop: SPACE(1) }}>
            {shortDate(m.createdAt)}
          </T>
        </View>
      ))}
      {(reply.message || close.message) && (
        <Callout tone="danger">{reply.message || close.message}</Callout>
      )}
      {closed ? (
        <Callout tone="info" style={{ marginTop: SPACE(4) }}>
          This ticket is closed. Open a new one if you still need help.
        </Callout>
      ) : (
        <View style={{ marginTop: SPACE(4) }}>
          <Input
            label="Reply"
            value={text}
            onChangeText={setText}
            multiline
            maxLength={5000}
            testID="ticket-reply"
          />
          <Button
            title="Send reply"
            icon={Send}
            loading={reply.pending}
            disabled={!text.trim()}
            onPress={() => reply.run()}
            testID="ticket-reply-send"
          />
          <Button
            title="Close ticket"
            variant="ghost"
            loading={close.pending}
            onPress={() => close.run()}
            style={{ marginTop: SPACE(2) }}
          />
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  bubble: {
    maxWidth: '88%',
    borderWidth: 1,
    borderRadius: RADIUS.card,
    padding: SPACE(3),
    marginBottom: SPACE(3),
  },
});

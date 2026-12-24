import { Pressable, StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, LifeBuoy, MessageCircle, Plus } from '../../components/icons';
import { Button, Callout, Card, Screen, T } from '../../components/ui';
import { api } from '../../api/client';
import { useBootstrap } from '../../lib/catalogue';
import { shortDate } from '../../lib/format';
import { RADIUS, SPACE, useTheme } from '../../theme';

export const TICKET_STATUS = {
  awaiting_support: { label: 'Waiting for us', tone: 'warning' },
  awaiting_customer: { label: 'Reply from us', tone: 'info' },
  open: { label: 'Open', tone: 'warning' },
  resolved: { label: 'Resolved', tone: 'success' },
  closed: { label: 'Closed', tone: 'subtle' },
};

export default function Support({ navigation }) {
  const { colors } = useTheme();
  const boot = useBootstrap();
  const q = useQuery({ queryKey: ['tickets'], queryFn: () => api('/support/tickets') });
  const chatUrl = boot.data?.chat?.url;
  const contact = boot.data?.site?.contact || {};
  return (
    <Screen refreshing={q.isRefetching} onRefresh={q.refetch}>
      <T variant="title" accessibilityRole="header">
        Support
      </T>
      <T variant="muted" style={{ marginTop: SPACE(1), marginBottom: SPACE(5) }}>
        We’re here 24/7. Most questions are answered within minutes.
      </T>
      {chatUrl && (
        <Card style={{ marginBottom: SPACE(4) }}>
          <View style={styles.row}>
            <MessageCircle size={24} color={colors.primary} />
            <T variant="heading" style={{ marginLeft: SPACE(2) }}>
              Chat with us
            </T>
          </View>
          <T variant="muted" style={{ marginVertical: SPACE(2) }}>
            Quick answers about orders, payments and your account.
          </T>
          <Button
            title="Start a chat"
            onPress={() => navigation.navigate('WebPage', { url: chatUrl, title: 'Chat' })}
          />
        </Card>
      )}
      <Button
        title="New support ticket"
        icon={Plus}
        variant={chatUrl ? 'secondary' : 'primary'}
        onPress={() => navigation.navigate('NewTicket')}
        testID="new-ticket"
      />
      {(contact.email || contact.phone) && (
        <T variant="small" style={{ marginTop: SPACE(3), textAlign: 'center' }}>
          {[contact.phone, contact.email].filter(Boolean).join(' · ')}
        </T>
      )}

      <T
        variant="heading"
        style={{ marginTop: SPACE(7), marginBottom: SPACE(3) }}
        accessibilityRole="header"
      >
        Your tickets
      </T>
      {q.isError && <Callout tone="danger">{q.error.message}</Callout>}
      {q.data?.items?.length === 0 && (
        <View style={{ alignItems: 'center', paddingVertical: SPACE(6) }}>
          <LifeBuoy size={36} color={colors.subtle} />
          <T variant="muted" style={{ marginTop: SPACE(2) }}>
            No tickets yet.
          </T>
        </View>
      )}
      {q.data?.items?.map((k) => {
        const st = TICKET_STATUS[k.status] || { label: k.status, tone: 'subtle' };
        return (
          <Pressable
            key={k.reference}
            onPress={() => navigation.navigate('Ticket', { reference: k.reference })}
            accessibilityRole="button"
            accessibilityLabel={`${k.subject}, ${st.label}`}
            style={[
              styles.ticket,
              { backgroundColor: colors.surface1, borderColor: colors.border },
            ]}
          >
            <View style={{ flex: 1 }}>
              <T style={{ fontWeight: '700' }} numberOfLines={1}>
                {k.subject}
              </T>
              <T variant="small">{`${k.reference} · ${shortDate(k.lastMessageAt || k.createdAt)}`}</T>
              <T
                variant="small"
                color={colors[st.tone] || colors.subtle}
                style={{ fontWeight: '700', marginTop: 2 }}
              >
                {st.label}
              </T>
            </View>
            <ChevronRight size={20} color={colors.subtle} />
          </Pressable>
        );
      })}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  ticket: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: SPACE(3.5),
    borderRadius: RADIUS.card,
    borderWidth: 1,
    marginBottom: SPACE(2.5),
  },
});

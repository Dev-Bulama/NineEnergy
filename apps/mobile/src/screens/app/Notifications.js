import { ActivityIndicator, FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Callout, T } from '../../components/ui';
import { api } from '../../api/client';
import { routeForLink } from '../../lib/links';
import { shortDate } from '../../lib/format';
import { useSubmit } from '../../lib/useSubmit';
import { SPACE, useTheme } from '../../theme';
import { openWebsite } from '../../lib/website';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export default function Notifications({ navigation }) {
  // Last items scroll clear of the system navigation bar (the app draws edge to edge).
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const qc = useQueryClient();
  const q = useInfiniteQuery({
    queryKey: ['notifications'],
    initialPageParam: null,
    queryFn: ({ pageParam }) =>
      api(`/notifications?limit=20${pageParam ? `&before=${pageParam}` : ''}`),
    getNextPageParam: (last) => last.nextBefore || undefined,
  });
  const items = q.data?.pages.flatMap((p) => p.items) || [];
  const unread = q.data?.pages[0]?.unread || 0;
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['notifications'] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
  };
  const readAll = useSubmit(async () => {
    await api('/notifications/read-all', { method: 'POST' });
    refresh();
  });
  const open = async (n) => {
    if (!n.readAt) api(`/notifications/${n.id}/read`, { method: 'POST' }).then(refresh, () => {});
    const route = routeForLink(n.link);
    if (route) navigation.navigate(route.screen, route.params);
    else if (n.link?.startsWith('/')) openWebsite(n.link);
  };
  return (
    <FlatList
      keyboardShouldPersistTaps="handled"
      style={{ backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: SPACE(5), paddingBottom: SPACE(10) + insets.bottom }}
      data={items}
      keyExtractor={(n) => String(n.id)}
      refreshing={q.isRefetching && !q.isFetchingNextPage}
      onRefresh={q.refetch}
      onEndReachedThreshold={0.4}
      onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && q.fetchNextPage()}
      ListHeaderComponent={
        <View style={{ marginBottom: SPACE(4) }}>
          <T variant="title" accessibilityRole="header">
            Notifications
          </T>
          {unread > 0 && (
            <Button
              title={`Mark all ${unread} as read`}
              variant="ghost"
              loading={readAll.pending}
              onPress={() => readAll.run()}
              style={{ alignSelf: 'flex-start', paddingHorizontal: 0 }}
            />
          )}
          {q.isError && <Callout tone="danger">{q.error.message}</Callout>}
        </View>
      }
      renderItem={({ item: n }) => (
        <Pressable
          onPress={() => open(n)}
          accessibilityRole="button"
          accessibilityLabel={`${n.readAt ? '' : 'Unread. '}${n.title}. ${n.body}`}
          style={[
            styles.row,
            {
              borderColor: colors.border,
              backgroundColor: n.readAt ? 'transparent' : colors.surface1,
            },
          ]}
        >
          <View
            style={[styles.dot, { backgroundColor: n.readAt ? 'transparent' : colors.primary }]}
          />
          <View style={{ flex: 1 }}>
            <T style={{ fontWeight: n.readAt ? '500' : '700' }}>{n.title}</T>
            <T variant="muted">{n.body}</T>
            <T variant="small" style={{ marginTop: SPACE(1) }}>
              {shortDate(n.createdAt)}
            </T>
          </View>
        </Pressable>
      )}
      ListEmptyComponent={
        q.isPending ? (
          <ActivityIndicator color={colors.primary} />
        ) : (
          <T variant="muted" style={{ textAlign: 'center', marginTop: SPACE(8) }}>
            You’re all caught up.
          </T>
        )
      }
      ListFooterComponent={
        q.isFetchingNextPage ? <ActivityIndicator color={colors.primary} /> : null
      }
    />
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    padding: SPACE(3.5),
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: SPACE(2.5),
  },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 8, marginRight: SPACE(3) },
});

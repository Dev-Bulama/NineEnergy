import { useState } from 'react';
import { ActivityIndicator, FlatList, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Search } from '../../components/icons';
import { Callout, Input, T } from '../../components/ui';
import Chips from '../../components/Chips';
import TransactionRow from '../../components/TransactionRow';
import { api } from '../../api/client';
import { useDebounced } from '../../lib/useDebounced';
import { SPACE, useTheme } from '../../theme';

const FILTERS = [
  { value: '', label: 'All' },
  { value: 'successful', label: 'Successful' },
  { value: 'pending', label: 'Pending' },
  { value: 'failed', label: 'Failed' },
  { value: 'reversed', label: 'Reversed' },
];

/** Every purchase, newest first, 20 at a time as the list scrolls. */
export default function Transactions({ navigation }) {
  const { colors } = useTheme();
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const term = useDebounced(search.trim(), 350);
  const q = useInfiniteQuery({
    queryKey: ['transactions', { status, term }],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => {
      const qs = new URLSearchParams({ page: String(pageParam), pageSize: '20' });
      if (status) qs.set('status', status);
      if (term) qs.set('search', term);
      return api(`/transactions?${qs}`);
    },
    getNextPageParam: (last) =>
      last.page * last.pageSize < last.total ? last.page + 1 : undefined,
  });
  const items = q.data?.pages.flatMap((p) => p.items) || [];
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <FlatList
        keyboardShouldPersistTaps="handled"
        data={items}
        keyExtractor={(t) => t.reference}
        contentContainerStyle={{ padding: SPACE(5), paddingBottom: SPACE(10) }}
        onRefresh={q.refetch}
        refreshing={q.isRefetching && !q.isFetchingNextPage}
        onEndReachedThreshold={0.4}
        onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && q.fetchNextPage()}
        ListHeaderComponent={
          <View>
            <T variant="title" accessibilityRole="header">
              Transactions
            </T>
            <Input
              style={{ marginTop: SPACE(4), marginBottom: SPACE(3) }}
              icon={Search}
              value={search}
              onChangeText={setSearch}
              placeholder="Number or reference"
              accessibilityLabel="Search transactions"
              autoCapitalize="none"
            />
            <Chips label="Status" scroll items={FILTERS} value={status} onChange={setStatus} />
            <View style={{ height: SPACE(4) }} />
            {q.isError && (
              <Callout tone="danger">{`${q.error.message} Pull down to try again.`}</Callout>
            )}
          </View>
        }
        renderItem={({ item }) => (
          <TransactionRow
            tx={item}
            onPress={() => navigation.navigate('Transaction', { reference: item.reference })}
          />
        )}
        ListEmptyComponent={
          q.isPending ? (
            <ActivityIndicator color={colors.primary} style={{ marginTop: SPACE(8) }} />
          ) : (
            !q.isError && (
              <T variant="muted" style={{ textAlign: 'center', marginTop: SPACE(8) }}>
                {status || term
                  ? 'No transactions match.'
                  : 'No transactions yet. Your purchases will show here.'}
              </T>
            )
          )
        }
        ListFooterComponent={
          q.isFetchingNextPage ? <ActivityIndicator color={colors.primary} /> : null
        }
      />
    </SafeAreaView>
  );
}

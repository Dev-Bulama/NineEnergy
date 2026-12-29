import {
  Announcements,
  HeroSlider,
  InlineBanner,
  Marquee,
  PopupFlyer,
} from '../../components/Banners';
import { Pressable, StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Bell,
  ChevronRight,
  Ellipsis,
  Gift,
  Globe,
  GraduationCap,
  Package,
  Phone,
  Plus,
  Tv,
  Wallet,
  Zap,
} from '../../components/icons';
import { Button, Callout, Logo, Screen, T } from '../../components/ui';
import TransactionRow from '../../components/TransactionRow';
import PushPrompt from '../../components/PushPrompt';
import { api } from '../../api/client';
import { useAuth } from '../../auth/AuthProvider';
import { naira } from '../../lib/format';
import { useBootstrap, useComingSoon } from '../../lib/catalogue';
import { StarRow } from '../settings/Stars';
import { useLatestPosts } from '../../lib/blog';
import { PostCard } from './WhatsNew';
import { RADIUS, SPACE, useTheme } from '../../theme';

const QUICK = [
  { category: 'electricity-bill', label: 'Buy\nElectricity', icon: Zap },
  { category: 'data', label: 'Buy\nData', icon: Globe },
  { category: 'airtime', label: 'Buy\nAirtime', icon: Phone },
  { category: 'tv-subscription', label: 'TV\nSubscription', icon: Tv },
];
// Gas and oil (coming soon) live on the More page, behind the three dots.
const MORE = [
  { category: 'education', label: 'Exam\nPINs', icon: GraduationCap },
  { screen: 'GiftShop', label: 'Gift\nshop', icon: Package },
  { screen: 'Referrals', label: 'Refer &\nearn', icon: Gift },
  { screen: 'Services', label: 'More\nservices', icon: Ellipsis },
];

function Tile({ item, onPress }) {
  const { colors } = useTheme();
  const Icon = item.icon;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={item.label.replace('\n', ' ')}
      style={({ pressed }) => [
        styles.tile,
        {
          backgroundColor: pressed ? colors.surface3 : colors.surface1,
          borderColor: colors.border,
        },
      ]}
    >
      <Icon size={30} color={colors.primary} />
      <T variant="small" color={colors.text} style={styles.tileText}>
        {item.label}
      </T>
    </Pressable>
  );
}

function SectionTitle({ title, action, onAction }) {
  const { colors } = useTheme();
  return (
    <View style={styles.section}>
      <View style={[styles.bar, { backgroundColor: colors.primary }]} />
      <T variant="heading" style={{ flex: 1 }} accessibilityRole="header">
        {title}
      </T>
      {action && (
        <Pressable
          onPress={onAction}
          accessibilityRole="link"
          accessibilityLabel={`${action}: ${title}`}
          hitSlop={10}
          style={styles.row}
        >
          <T color={colors.primaryInk} style={{ fontWeight: '600', marginRight: 4 }}>
            {action}
          </T>
          <ArrowRight size={18} color={colors.primaryInk} />
        </Pressable>
      )}
    </View>
  );
}

/** Gold Stars progress at a glance; opens the Gold Stars screen. Only while it's running. */
function GoldStarsCard({ onPress }) {
  const { colors } = useTheme();
  const q = useQuery({ queryKey: ['stars'], queryFn: () => api('/stars') });
  const d = q.data;
  if (!d?.enabled) return null;
  const left = 15 - d.steps;
  const line =
    left === 0
      ? d.canEnter
        ? 'All five gold! Post your entry in the draw.'
        : 'All five gold! Kept for the next draw.'
      : `${d.steps} of 15 · ${left} more ${naira(d.minFunding)}+ top-up${left === 1 ? '' : 's'} to the draw`;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Gold Stars. ${line}`}
      testID="home-gold-stars"
      style={({ pressed }) => [
        styles.stars,
        {
          backgroundColor: colors.surface1,
          borderColor: left === 0 ? colors.primary : colors.border,
          opacity: pressed ? 0.85 : 1,
        },
      ]}
    >
      <View style={{ flex: 1 }}>
        <T variant="heading">Gold Stars</T>
        <View style={{ marginVertical: SPACE(2) }}>
          <StarRow stars={d.stars} size="small" testPrefix="home-star" />
        </View>
        <T variant="small">{line}</T>
      </View>
      <ChevronRight size={24} color={colors.muted} />
    </Pressable>
  );
}

export default function Home({ navigation }) {
  const { colors } = useTheme();
  const { user } = useAuth();
  const q = useQuery({ queryKey: ['dashboard'], queryFn: () => api('/dashboard') });
  const d = q.data;
  const soon = useComingSoon();
  const { data: bootstrap } = useBootstrap();
  const news = useLatestPosts(10);
  const latest = news.data?.items?.[0];
  const buy = (item) =>
    item.screen
      ? navigation.navigate(item.screen)
      : soon(item.category)
        ? navigation.navigate('ComingSoon', { slug: item.category })
        : navigation.navigate('Buy', { category: item.category });

  return (
    <Screen refreshing={q.isRefetching} onRefresh={q.refetch}>
      <View style={[styles.row, { justifyContent: 'space-between' }]}>
        <Logo size={46} />
        <Pressable
          onPress={() => navigation.navigate('Notifications')}
          accessibilityRole="button"
          accessibilityLabel={d?.unread ? `Notifications, ${d.unread} unread` : 'Notifications'}
          hitSlop={10}
        >
          <Bell size={28} color={colors.text} />
          {d?.unread > 0 && (
            <View style={[styles.dot, { backgroundColor: colors.flame }]}>
              <T variant="small" color="#FFFFFF" style={{ fontWeight: '700', fontSize: 11 }}>
                {d.unread > 9 ? '9+' : d.unread}
              </T>
            </View>
          )}
        </Pressable>
      </View>

      <Announcements />
      <Marquee />
      <PushPrompt />

      <View
        style={[styles.wallet, { backgroundColor: colors.surface1, borderColor: colors.primary }]}
        testID="wallet-card"
      >
        <View style={styles.row}>
          <View style={[styles.walletIcon, { borderColor: colors.borderStrong }]}>
            <Wallet size={30} color={colors.primary} />
          </View>
          <View style={{ flex: 1, marginLeft: SPACE(3) }}>
            <T variant="heading" numberOfLines={1}>
              {`Hello, ${user?.firstName || 'there'} 👋`}
            </T>
            <T variant="small">Powering your world, anytime!</T>
          </View>
        </View>
        <T variant="muted" style={{ marginTop: SPACE(4) }}>
          Wallet balance
        </T>
        <T variant="title" style={{ fontSize: 32, lineHeight: 40 }} testID="wallet-balance">
          {d ? naira(d.balance) : q.isError ? '—' : '…'}
        </T>
        <Button
          title="Fund wallet"
          icon={Plus}
          style={{ marginTop: SPACE(3), alignSelf: 'flex-start' }}
          onPress={() => navigation.navigate('Wallet')}
        />
      </View>

      {q.isError && (
        <Callout tone="danger" style={{ marginTop: SPACE(4) }}>
          {`${q.error.message} Pull down to try again.`}
        </Callout>
      )}

      <HeroSlider />

      <View style={[styles.grid, { marginTop: SPACE(5) }]}>
        {QUICK.map((it) => (
          <Tile key={it.category} item={it} onPress={() => buy(it)} />
        ))}
      </View>

      {bootstrap?.features?.goldStars ? (
        <GoldStarsCard onPress={() => navigation.navigate('GoldStars')} />
      ) : null}

      <SectionTitle
        title="Our services"
        action="See all"
        onAction={() => navigation.navigate('Services')}
      />
      <View style={styles.grid}>
        {MORE.map((it) => (
          <Tile key={it.label} item={it} onPress={() => buy(it)} />
        ))}
      </View>

      <InlineBanner placement="app_home" />

      {latest && (
        <>
          <SectionTitle
            title="What’s new"
            action="See all"
            onAction={() => navigation.navigate('WhatsNew')}
          />
          <PostCard post={latest} compact />
        </>
      )}

      <SectionTitle
        title="Recent transactions"
        action="View all"
        onAction={() => navigation.navigate('Transactions')}
      />
      {d?.recent?.length
        ? d.recent.map((tx) => (
            <TransactionRow
              key={tx.reference}
              tx={tx}
              onPress={() => navigation.navigate('Transaction', { reference: tx.reference })}
            />
          ))
        : d && <T variant="muted">No transactions yet. Your purchases will show here.</T>}
      <PopupFlyer />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  dot: {
    position: 'absolute',
    top: -6,
    right: -8,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  wallet: { marginTop: SPACE(5), borderWidth: 1, borderRadius: 24, padding: SPACE(5) },
  walletIcon: {
    width: 60,
    height: 60,
    borderRadius: 30,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grid: { flexDirection: 'row', gap: SPACE(2.5) },
  stars: {
    marginTop: SPACE(4),
    borderWidth: 1,
    borderRadius: RADIUS.card,
    padding: SPACE(4),
    flexDirection: 'row',
    alignItems: 'center',
  },
  tile: {
    flex: 1,
    aspectRatio: 0.95,
    borderRadius: RADIUS.card,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACE(1.5),
  },
  tileText: { textAlign: 'center', marginTop: SPACE(2), fontWeight: '600' },
  section: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: SPACE(7),
    marginBottom: SPACE(3),
  },
  bar: { width: 4, height: 24, borderRadius: 2, marginRight: SPACE(3) },
});

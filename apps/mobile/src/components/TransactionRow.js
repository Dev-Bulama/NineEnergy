import { Pressable, StyleSheet, View } from 'react-native';
import { Droplet, Flame, Globe, Phone, Tv, Wallet, Zap } from './icons';
import { naira, shortDate, STATUS } from '../lib/format';
import { RADIUS, SPACE, useTheme } from '../theme';
import { T } from './ui';

const ICONS = {
  'electricity-bill': Zap,
  data: Globe,
  airtime: Phone,
  'tv-subscription': Tv,
  gas: Flame,
  oil: Droplet,
};

export default function TransactionRow({ tx, onPress }) {
  const { colors } = useTheme();
  const Icon = ICONS[tx.service?.category] || Wallet;
  const status = STATUS[tx.status] || { label: tx.status, tone: 'info' };
  const tone = colors[status.tone];
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={`${tx.service?.shortName || 'Transaction'}, ${naira(tx.total)}, ${status.label}, ${shortDate(tx.createdAt)}`}
      style={[styles.row, { backgroundColor: colors.surface1, borderColor: colors.border }]}
    >
      <View style={[styles.icon, { borderColor: colors.borderStrong }]}>
        <Icon size={22} color={colors.primary} />
      </View>
      <View style={{ flex: 1, marginHorizontal: SPACE(3) }}>
        <T style={{ fontWeight: '700' }} numberOfLines={1}>
          {tx.service?.shortName || tx.service?.name || 'Purchase'}
        </T>
        <T variant="small" numberOfLines={1}>
          {shortDate(tx.createdAt)}
        </T>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <T
          style={{ fontWeight: '700' }}
          color={tx.status === 'successful' ? colors.success : colors.text}
        >
          {naira(tx.total)}
        </T>
        <View style={[styles.badge, { borderColor: tone }]}>
          <T variant="small" color={tone} style={{ fontWeight: '600' }}>
            {status.label}
          </T>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: SPACE(3.5),
    borderRadius: RADIUS.card,
    borderWidth: 1,
    marginBottom: SPACE(2.5),
  },
  icon: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: { borderWidth: 1, borderRadius: RADIUS.pill, paddingHorizontal: SPACE(2), marginTop: 4 },
});

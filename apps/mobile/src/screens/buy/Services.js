import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Callout, Loading, Screen, T } from '../../components/ui';
import { ChevronDown, ChevronRight } from '../../components/icons';
import {
  CATEGORY_ICONS,
  SOON_COPY,
  SOON_SERVICES,
  useCatalogue,
  useComingSoon,
} from '../../lib/catalogue';
import { RADIUS, SPACE, useTheme } from '../../theme';

function Row({ icon: Icon, title, subtitle, onPress, badge }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={badge ? `${title}, ${badge}` : title}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: pressed ? colors.surface3 : colors.surface1,
          borderColor: colors.border,
        },
      ]}
    >
      <View style={[styles.icon, { backgroundColor: colors.surface2 }]}>
        <Icon size={24} color={colors.primary} />
      </View>
      <View style={{ flex: 1, marginHorizontal: SPACE(3) }}>
        <T style={{ fontWeight: '700' }}>{title}</T>
        {subtitle && <T variant="small">{subtitle}</T>}
      </View>
      {badge && (
        <View style={[styles.badge, { borderColor: colors.primary }]}>
          <T variant="small" color={colors.primaryInk} style={{ fontWeight: '700' }}>
            {badge}
          </T>
        </View>
      )}
      <ChevronRight size={20} color={colors.subtle} />
    </Pressable>
  );
}

/** Everything the customer can buy, from the catalogue the admin manages. */
export default function Services({ navigation }) {
  const q = useCatalogue();
  const soon = useComingSoon();
  const [more, setMore] = useState(false);
  const { colors } = useTheme();
  if (q.isPending) return <Loading />;
  return (
    <Screen edges={['left', 'right']} refreshing={q.isRefetching} onRefresh={q.refetch}>
      <T variant="title" accessibilityRole="header">
        Pay bills
      </T>
      <T variant="muted" style={{ marginTop: SPACE(1), marginBottom: SPACE(5) }}>
        Airtime, data, electricity, cable TV and exam PINs, paid from your wallet.
      </T>
      {q.isError && <Callout tone="danger">{`${q.error.message} Pull down to try again.`}</Callout>}
      {q.data?.categories.length === 0 && (
        <Callout tone="info">
          Services appear here once they’re switched on. Please check back soon.
        </Callout>
      )}
      {q.data?.categories.map((c) => (
        <Row
          key={c.slug}
          icon={CATEGORY_ICONS[c.icon] || CATEGORY_ICONS.grid}
          title={c.name}
          subtitle={c.services
            .map((s) => s.shortName)
            .slice(0, 4)
            .join(' · ')}
          onPress={() => navigation.navigate('Buy', { category: c.slug })}
        />
      ))}
      {/* Coming-soon services (gas, oil) wait behind "More". */}
      {SOON_SERVICES.some(soon) && (
        <Pressable
          onPress={() => setMore((v) => !v)}
          accessibilityRole="button"
          accessibilityState={{ expanded: more }}
          testID="services-more"
          style={({ pressed }) => [
            styles.more,
            { borderColor: colors.border, opacity: pressed ? 0.7 : 1 },
          ]}
        >
          <T style={{ fontWeight: '700' }}>{more ? 'Show less' : 'More'}</T>
          <ChevronDown
            size={18}
            color={colors.text}
            style={{ transform: [{ rotate: more ? '180deg' : '0deg' }] }}
          />
        </Pressable>
      )}
      {more && SOON_SERVICES.some(soon) && (
        <T variant="label" accessibilityRole="header" style={{ marginTop: SPACE(4) }}>
          Coming soon
        </T>
      )}
      {(more ? SOON_SERVICES.filter(soon) : []).map((slug) => (
        <Row
          key={slug}
          icon={SOON_COPY[slug].icon}
          title={SOON_COPY[slug].name}
          badge="Soon"
          onPress={() => navigation.navigate('ComingSoon', { slug })}
        />
      ))}
    </Screen>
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
  more: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: SPACE(1.5),
    minHeight: 44,
    paddingHorizontal: SPACE(4),
    borderWidth: 1,
    borderRadius: 22,
    marginTop: SPACE(2),
  },
  icon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  badge: {
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingHorizontal: SPACE(2),
    marginRight: SPACE(2),
  },
});

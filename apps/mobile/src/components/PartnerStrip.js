import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { API_URL } from '../config';
import { openExternal } from '../lib/website';
import { RADIUS, SPACE, useTheme } from '../theme';
import { useReduceMotion } from './Banners';
import { T } from './ui';

const SPEED = 35; // points per second
const TILE = { width: 104, height: 52 };

function Logo({ p }) {
  const tile = (
    <View style={styles.tile}>
      <Image
        source={{ uri: `${API_URL}${p.logo}` }}
        style={styles.logo}
        resizeMode="contain"
        accessibilityIgnoresInvertColors
      />
    </View>
  );
  if (!p.url)
    return (
      <View accessible accessibilityLabel={p.name}>
        {tile}
      </View>
    );
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${p.name}, opens their website`}
      onPress={() => openExternal(p.url)}
    >
      {tile}
    </Pressable>
  );
}

/**
 * Partner logos sliding across the welcome screen. Admins manage them (Admin › Content ›
 * Partners); with none, or when the list can't load, nothing shows. With "reduce motion" on,
 * the logos sit still in a row the visitor can swipe.
 */
export default function PartnerStrip() {
  const { colors } = useTheme();
  const reduce = useReduceMotion();
  const q = useQuery({
    queryKey: ['partners'],
    queryFn: () => api('/partners', { auth: false }),
    staleTime: 5 * 60_000,
    retry: 1,
  });
  const items = q.data?.items || [];
  const x = useRef(new Animated.Value(0)).current;
  const [rowWidth, setRowWidth] = useState(0);
  const moving = !reduce && items.length > 0 && rowWidth > 0;

  useEffect(() => {
    if (!moving) return undefined;
    x.setValue(0);
    // Two copies of the row side by side: sliding exactly one row's width and starting over
    // looks endless.
    const loop = Animated.loop(
      Animated.timing(x, {
        toValue: -rowWidth,
        duration: (rowWidth / SPEED) * 1000,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [moving, rowWidth, x]);

  if (!items.length) return null;
  const row = (copy) => (
    <View
      key={copy}
      testID={`partner-row-${copy}`}
      style={styles.row}
      onLayout={copy === 0 ? (e) => setRowWidth(e.nativeEvent.layout.width) : undefined}
      importantForAccessibility={copy === 0 ? 'auto' : 'no-hide-descendants'}
      accessibilityElementsHidden={copy !== 0}
    >
      {items.map((p) => (
        <Logo key={`${copy}-${p.id}`} p={p} />
      ))}
    </View>
  );

  return (
    <View testID="partner-strip" style={{ marginTop: SPACE(6) }}>
      <T variant="small" color={colors.muted} style={styles.caption}>
        OUR PARTNERS
      </T>
      {reduce ? (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          horizontal
          showsHorizontalScrollIndicator={false}
        >
          {row(0)}
        </ScrollView>
      ) : (
        <View style={styles.window}>
          <Animated.View style={[styles.track, { transform: [{ translateX: x }] }]}>
            {row(0)}
            {row(1)}
          </Animated.View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  caption: { letterSpacing: 1.2, marginBottom: SPACE(3), fontWeight: '600', fontSize: 12 },
  window: { overflow: 'hidden', marginHorizontal: -SPACE(5) },
  track: { flexDirection: 'row' },
  row: { flexDirection: 'row', gap: SPACE(3), paddingRight: SPACE(3) },
  tile: {
    ...TILE,
    borderRadius: RADIUS.input,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACE(3),
  },
  logo: { width: TILE.width - SPACE(6), height: TILE.height - SPACE(4) },
});

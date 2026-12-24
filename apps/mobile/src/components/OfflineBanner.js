import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { onlineManager } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WifiOff } from './icons';
import { T } from './ui';
import { SPACE, useTheme } from '../theme';

// Queries wait while the phone is offline and refresh as soon as it reconnects.
onlineManager.setEventListener((setOnline) =>
  NetInfo.addEventListener((s) =>
    setOnline(s.isConnected !== false && s.isInternetReachable !== false),
  ),
);

/**
 * A strip across the top while there is no connection. It sits above the app (App.js gives
 * the app its own safe-area provider underneath), so it pushes screens down, never covers them.
 */
export default function OfflineBanner() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [offline, setOffline] = useState(false);
  useEffect(
    () =>
      NetInfo.addEventListener((s) =>
        setOffline(s.isConnected === false || s.isInternetReachable === false),
      ),
    [],
  );
  if (!offline) return null;
  return (
    <View
      style={[styles.bar, { paddingTop: insets.top + SPACE(1.5), backgroundColor: colors.warning }]}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      testID="offline-banner"
      pointerEvents="none"
    >
      <WifiOff size={16} color="#000000" />
      <T color="#000000" style={{ fontWeight: '700', marginLeft: SPACE(2) }}>
        You’re offline. Showing what was last loaded.
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: SPACE(1.5),
  },
});

import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Bell } from './icons';
import { Button, T } from './ui';
import { askPermission, pushAllowed, pushAsked, registerToken } from '../push';
import { setPref } from '../lib/prefs';
import { RADIUS, SPACE, useTheme } from '../theme';

/**
 * Says why we'd like to send notifications before the system asks. Shown on Home until the
 * customer answers once; offers and news stay off unless they switch them on in Settings.
 */
export default function PushPrompt() {
  const { colors } = useTheme();
  const [show, setShow] = useState(false);
  useEffect(() => {
    let live = true;
    Promise.all([pushAsked(), pushAllowed()]).then(([asked, allowed]) => {
      if (live) setShow(!asked && !allowed);
    });
    return () => {
      live = false;
    };
  }, []);
  if (!show) return null;
  const allow = async () => {
    setShow(false);
    if (await askPermission()) registerToken();
  };
  const later = () => {
    setShow(false);
    setPref('pushAsked', '1');
  };
  return (
    <View
      testID="push-prompt"
      style={[styles.card, { backgroundColor: colors.surface1, borderColor: colors.border }]}
    >
      <View style={styles.row}>
        <View style={[styles.icon, { backgroundColor: colors.surface2 }]}>
          <Bell color={colors.primaryInk} size={20} />
        </View>
        <View style={{ flex: 1 }}>
          <T variant="label">Get your token the moment it’s ready</T>
          <T variant="small" style={{ marginTop: SPACE(1) }}>
            We’ll tell you when a purchase completes, your wallet is funded, or there’s a new
            sign-in. No spam: offers stay off unless you turn them on.
          </T>
        </View>
      </View>
      <View style={styles.actions}>
        <Button title="Not now" variant="ghost" onPress={later} style={{ flex: 1 }} />
        <Button title="Turn on" onPress={allow} style={{ flex: 1 }} testID="push-allow" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: RADIUS.card, padding: SPACE(4), marginTop: SPACE(4) },
  row: { flexDirection: 'row', gap: SPACE(3) },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', gap: SPACE(3), marginTop: SPACE(4) },
});

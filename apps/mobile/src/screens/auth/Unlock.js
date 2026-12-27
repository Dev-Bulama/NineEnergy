import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Fingerprint, ScanFace } from '../../components/icons';
import { Button, Callout, Logo, T } from '../../components/ui';
import { useAuth } from '../../auth/AuthProvider';
import { biometryLabel, biometryType } from '../../auth/biometricPin';
import { SPACE, useTheme } from '../../theme';

/**
 * Drawn over the whole app while it is locked: the fingerprint / face prompt opens by itself,
 * and "Sign in with password" signs out instead (for a phone that's lost its enrolment).
 */
export default function Unlock() {
  const { colors } = useTheme();
  const { user, unlock, signOut } = useAuth();
  const [type, setType] = useState(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const label = biometryLabel(type);
  const Icon = type === 'FaceID' || type === 'Face' ? ScanFace : Fingerprint;

  const tryUnlock = useCallback(async () => {
    setBusy(true);
    setFailed(false);
    const ok = await unlock();
    setBusy(false);
    if (!ok) setFailed(true);
  }, [unlock]);

  useEffect(() => {
    biometryType().then(setType);
    tryUnlock();
  }, [tryUnlock]);

  return (
    <View
      style={[StyleSheet.absoluteFill, styles.wrap, { backgroundColor: colors.bg }]}
      accessibilityViewIsModal
      testID="unlock-screen"
    >
      <Logo size={52} />
      <View style={[styles.ring, { borderColor: colors.primary }]}>
        <Icon size={56} color={colors.primary} />
      </View>
      <T variant="title" style={{ textAlign: 'center' }} accessibilityRole="header">
        {user?.firstName ? `Welcome back, ${user.firstName}` : 'Welcome back'}
      </T>
      <T variant="muted" style={{ textAlign: 'center', marginTop: SPACE(2) }}>
        {`Use your ${label} to open the app.`}
      </T>
      {failed && (
        <Callout tone="warning" style={{ marginTop: SPACE(5), alignSelf: 'stretch' }}>
          {`That didn’t work. Try your ${label} again, or sign in with your password.`}
        </Callout>
      )}
      <View style={{ alignSelf: 'stretch', marginTop: SPACE(8), gap: SPACE(3) }}>
        <Button
          title={`Unlock with ${label}`}
          icon={Icon}
          loading={busy}
          onPress={tryUnlock}
          testID="unlock-button"
        />
        <Button title="Sign in with password instead" variant="ghost" onPress={signOut} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACE(6),
    zIndex: 100,
    elevation: 100,
  },
  ring: {
    width: 120,
    height: 120,
    borderRadius: 60,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: SPACE(10),
    marginBottom: SPACE(6),
  },
});

import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Switch } from 'react-native';
import {
  Check,
  ChevronRight,
  Fingerprint,
  LogOut,
  Moon,
  ScanFace,
  Sun,
} from '../../components/icons';
import { Callout, Card, Screen, T } from '../../components/ui';
import { useAuth } from '../../auth/AuthProvider';
import {
  biometryLabel,
  biometryType,
  clearBiometricPin,
  hasBiometricPin,
} from '../../auth/biometricPin';
import { appLockEnabled, disableAppLock, enableAppLock } from '../../auth/appLock';
import { APP_VERSION, API_URL } from '../../config';
import { SPACE, useTheme } from '../../theme';
import { useBootstrap } from '../../lib/catalogue';

const LINKS = [
  { title: 'Profile', screen: 'Profile' },
  { title: 'Wallet', screen: 'Wallet' },
  { title: 'Transaction PIN', screen: 'PinSetup' },
  { title: 'Security', screen: 'Security' },
  { title: 'Saved numbers', screen: 'Beneficiaries' },
  { title: 'Auto top-ups', screen: 'Scheduled' },
  { title: 'Refer & earn', screen: 'Referrals' },
  { title: 'What’s new', screen: 'WhatsNew' },
  { title: 'Gift shop', screen: 'GiftShop' },
  { title: 'Gold Stars', screen: 'GoldStars', feature: 'goldStars' },
  { title: 'Marketer', screen: 'Marketer' },
  { title: 'Withdraw earnings', screen: 'Withdraw', feature: 'withdrawals' },
];

function Row({ title, onPress, icon: Icon, right, danger, selected, role = 'button' }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={role}
      accessibilityState={
        role === 'radio' || role === 'switch' ? { checked: Boolean(selected) } : undefined
      }
      style={({ pressed }) => [
        styles.row,
        { borderColor: colors.border, opacity: pressed ? 0.7 : 1 },
      ]}
    >
      {Icon && (
        <Icon
          size={20}
          color={danger ? colors.danger : colors.muted}
          style={{ marginRight: SPACE(3) }}
        />
      )}
      <T style={{ flex: 1 }} color={danger ? colors.danger : colors.text}>
        {title}
      </T>
      {right}
    </Pressable>
  );
}

export default function Settings({ navigation }) {
  const { colors, mode, setMode } = useTheme();
  const { data: bootstrap } = useBootstrap();
  const { user, signOut } = useAuth();
  const [bio, setBio] = useState(null);
  // What the phone offers (fingerprint / Face ID), and whether the app lock is on.
  const [device, setDevice] = useState(null);
  const [lock, setLock] = useState(false);
  const [lockError, setLockError] = useState(null);
  useEffect(
    () =>
      navigation.addListener('focus', async () => {
        const type = await biometryType();
        setDevice(type);
        setBio((await hasBiometricPin()) ? type : null);
        setLock(await appLockEnabled());
      }),
    [navigation],
  );
  const toggleLock = async () => {
    setLockError(null);
    try {
      if (lock) {
        await disableAppLock();
        setLock(false);
      } else setLock(await enableAppLock());
    } catch (err) {
      setLockError(err.message);
    }
  };
  return (
    <Screen>
      <T variant="title" accessibilityRole="header">
        Settings
      </T>
      <Card style={{ marginTop: SPACE(5) }}>
        <T variant="heading">{`${user?.firstName || ''} ${user?.lastName || ''}`.trim()}</T>
        <T variant="muted">{user?.email}</T>
        {user?.customerId && (
          <T variant="small" style={{ marginTop: SPACE(2) }} selectable>
            {`Customer ID: ${user.customerId}`}
          </T>
        )}
      </Card>

      <T variant="label" style={{ marginTop: SPACE(6) }}>
        Appearance
      </T>
      <Card style={{ paddingVertical: 0 }} accessibilityRole="radiogroup">
        {[
          ['dark', 'Dark', Moon],
          ['light', 'Light', Sun],
        ].map(([m, label, Icon]) => (
          <Row
            key={m}
            title={label}
            icon={Icon}
            role="radio"
            selected={mode === m}
            onPress={() => setMode(m)}
            right={mode === m ? <Check size={20} color={colors.primary} /> : null}
          />
        ))}
      </Card>

      {device && (
        <>
          <T variant="label" style={{ marginTop: SPACE(6) }}>
            Sign-in
          </T>
          <Card style={{ paddingVertical: 0 }}>
            <Row
              title={`Sign in with ${biometryLabel(device)}`}
              icon={device === 'FaceID' || device === 'Face' ? ScanFace : Fingerprint}
              role="switch"
              selected={lock}
              onPress={toggleLock}
              right={
                <Switch
                  value={lock}
                  onValueChange={toggleLock}
                  trackColor={{ false: colors.borderStrong, true: colors.primary }}
                  thumbColor="#FFFFFF"
                  accessibilityLabel={`Sign in with ${biometryLabel(device)}`}
                  testID="app-lock-switch"
                />
              }
            />
          </Card>
          <T variant="small" style={{ marginTop: SPACE(2) }}>
            {lock
              ? `The app asks for your ${biometryLabel(device)} when you open it.`
              : `Open the app with your ${biometryLabel(device)} instead of signing in again.`}
          </T>
          {lockError && (
            <Callout tone="danger" style={{ marginTop: SPACE(2) }}>
              {lockError}
            </Callout>
          )}
        </>
      )}

      <T variant="label" style={{ marginTop: SPACE(6) }}>
        Account
      </T>
      <Card style={{ paddingVertical: 0 }}>
        {LINKS.filter((l) => !l.feature || bootstrap?.features?.[l.feature]).map((l) => (
          <Row
            key={l.title}
            title={l.title}
            onPress={() =>
              l.screen ? navigation.navigate(l.screen) : navigation.navigate('Pending', l)
            }
            right={<ChevronRight size={20} color={colors.subtle} />}
          />
        ))}
        {bio && (
          <Row
            title={`Stop paying with ${biometryLabel(bio)}`}
            onPress={async () => {
              await clearBiometricPin();
              setBio(null);
            }}
          />
        )}
        <Row title="Sign out" icon={LogOut} danger onPress={signOut} />
      </Card>
      <T variant="small" style={{ textAlign: 'center', marginTop: SPACE(6) }}>
        {`The Nine Energy · version ${APP_VERSION}\nServer: ${API_URL.replace(/^https?:\/\//, '')}`}
      </T>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});

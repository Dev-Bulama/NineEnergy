import { useEffect, useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { Check, ChevronRight, LogOut, Moon, Sun } from '../../components/icons';
import { Card, Screen, T } from '../../components/ui';
import { useAuth } from '../../auth/AuthProvider';
import {
  biometryLabel,
  biometryType,
  clearBiometricPin,
  hasBiometricPin,
} from '../../auth/biometricPin';
import { APP_VERSION } from '../../config';
import { SPACE, useTheme } from '../../theme';

const LINKS = [
  { title: 'Profile', screen: 'Profile' },
  { title: 'Wallet', screen: 'Wallet' },
  { title: 'Transaction PIN', screen: 'PinSetup' },
  { title: 'Security', screen: 'Security' },
  { title: 'Verification (KYC)', screen: 'Kyc' },
  { title: 'Saved numbers', screen: 'Beneficiaries' },
  { title: 'Auto top-ups', screen: 'Scheduled' },
  { title: 'Refer & earn', screen: 'Referrals' },
  { title: 'Gift shop', screen: 'GiftShop' },
  { title: 'Marketer', screen: 'Marketer' },
  { title: 'Withdraw earnings', screen: 'Withdraw' },
];

function Row({ title, onPress, icon: Icon, right, danger, selected, role = 'button' }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={role}
      accessibilityState={role === 'radio' ? { checked: Boolean(selected) } : undefined}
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
  const { user, signOut } = useAuth();
  const [bio, setBio] = useState(null);
  useEffect(
    () =>
      navigation.addListener('focus', async () => {
        setBio((await hasBiometricPin()) ? await biometryType() : null);
      }),
    [navigation],
  );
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

      <T variant="label" style={{ marginTop: SPACE(6) }}>
        Account
      </T>
      <Card style={{ paddingVertical: 0 }}>
        {LINKS.map((l) => (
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
        {`The Nine Energy · version ${APP_VERSION}`}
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

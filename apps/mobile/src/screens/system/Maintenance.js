import { View } from 'react-native';
import { Wrench } from '../../components/icons';
import { Button, Logo, Screen, T } from '../../components/ui';
import { SPACE, useTheme } from '../../theme';

export default function Maintenance({ message, onRetry, retrying }) {
  const { colors } = useTheme();
  return (
    <Screen scroll={false}>
      <Logo />
      <View style={{ flex: 1, justifyContent: 'center' }}>
        <Wrench size={44} color={colors.primary} />
        <T variant="title" style={{ marginTop: SPACE(5) }}>
          We’ll be right back
        </T>
        <T variant="muted" style={{ marginTop: SPACE(3), fontSize: 17, lineHeight: 25 }}>
          {message || 'We’re doing some quick maintenance. Your wallet and transactions are safe.'}
        </T>
      </View>
      <Button title="Try again" loading={retrying} onPress={onRetry} />
    </Screen>
  );
}

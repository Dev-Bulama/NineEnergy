import { Linking } from 'react-native';
import { Hourglass } from '../../components/icons';
import { Button, Screen, T } from '../../components/ui';
import { API_URL } from '../../config';
import { SPACE, useTheme } from '../../theme';

/**
 * Placeholder for screens that arrive in the next app parts of Stage 13. Points at the
 * same page on the website so nothing is out of reach in the meantime.
 */
export default function Pending({ route }) {
  const { colors } = useTheme();
  const { title = 'Coming soon', webPath = '/app' } = route.params || {};
  return (
    <Screen edges={['left', 'right']}>
      <Hourglass size={40} color={colors.primary} />
      <T variant="title" style={{ marginTop: SPACE(4) }}>
        {title}
      </T>
      <T variant="muted" style={{ marginTop: SPACE(3), marginBottom: SPACE(6) }}>
        This part of the app is on its way. You can do it on our website for now.
      </T>
      <Button
        title="Open the website"
        variant="secondary"
        onPress={() => Linking.openURL(`${API_URL}${webPath}`)}
      />
    </Screen>
  );
}

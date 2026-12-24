import { Platform, View } from 'react-native';
import { Download } from '../../components/icons';
import { Button, Logo, Screen, T } from '../../components/ui';
import { API_URL, APP_VERSION, STORE_URL } from '../../config';
import { SPACE } from '../../theme';
import { openExternal } from '../../lib/website';

/** Blocks the app when it is older than the minimum version the admin set. */
export default function UpdateRequired({ minVersion, storeUrl }) {
  return (
    <Screen scroll={false}>
      <Logo />
      <View style={{ flex: 1, justifyContent: 'center' }}>
        <T variant="title">Time to update</T>
        <T variant="muted" style={{ marginTop: SPACE(3), fontSize: 17, lineHeight: 25 }}>
          {`This version of The Nine Energy (${APP_VERSION}) is no longer supported. Please update to version ${minVersion} or newer to keep buying.`}
        </T>
      </View>
      <Button
        title="Update now"
        icon={Download}
        onPress={() => openExternal(storeUrl || STORE_URL[Platform.OS] || API_URL)}
      />
    </Screen>
  );
}

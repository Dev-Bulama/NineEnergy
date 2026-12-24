import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { useTheme } from '../../theme';

/**
 * In-app browser for pages we trust: payment checkout and the chat widget.
 * `returnPaths`: when the page navigates to one of these paths (the website's own callback
 * pages), the app takes over instead of loading them — see onReturn screens.
 */
export default function WebPage({ route, navigation }) {
  const { colors } = useTheme();
  const { url, returnPaths = [], onReturn } = route.params || {};
  const [loading, setLoading] = useState(true);
  const intercept = (req) => {
    let path = '';
    try {
      path = new URL(req.url).pathname.replace(/\/+$/, '');
    } catch {
      return true;
    }
    const hit = returnPaths.find((p) => path === p);
    if (hit && onReturn) {
      navigation.replace(onReturn.screen, { ...onReturn.params, returnedTo: hit, url: req.url });
      return false;
    }
    return true;
  };
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <WebView
        source={{ uri: url }}
        onShouldStartLoadWithRequest={intercept}
        onLoadEnd={() => setLoading(false)}
        javaScriptEnabled
        domStorageEnabled
        setSupportMultipleWindows={false}
        style={{ flex: 1, backgroundColor: colors.bg }}
      />
      {loading && (
        <View
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: 0,
            right: 0,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <ActivityIndicator size="large" color={colors.primary} accessibilityLabel="Loading" />
        </View>
      )}
    </View>
  );
}

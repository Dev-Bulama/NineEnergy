import { useRef, useState } from 'react';
import { ActivityIndicator, Linking, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { useTheme } from '../../theme';

/**
 * Android "intent://host/path#Intent;scheme=bankapp;package=com.bank;S.browser_fallback_url=…;end"
 * links (used by bank and USSD buttons) → the app's own link, then the page's fallback, then
 * the app's Play Store page.
 */
export function intentTargets(url) {
  const m = /^intent:\/\/([^#]*)#Intent;(.*)end;?$/i.exec(String(url || ''));
  if (!m) return [url];
  const params = Object.fromEntries(
    m[2]
      .split(';')
      .filter(Boolean)
      .map((kv) => {
        const i = kv.indexOf('=');
        return i < 0 ? [kv, ''] : [kv.slice(0, i), kv.slice(i + 1)];
      }),
  );
  const out = [];
  if (params.scheme) out.push(`${params.scheme}://${m[1]}`);
  if (params['S.browser_fallback_url']) {
    try {
      out.push(decodeURIComponent(params['S.browser_fallback_url']));
    } catch {
      // malformed fallback: skip it
    }
  }
  if (params.package) out.push(`market://details?id=${params.package}`);
  return out;
}

async function openOutside(url) {
  for (const target of intentTargets(url)) {
    try {
      await Linking.openURL(target);
      return;
    } catch {
      // try the next one
    }
  }
}

const pathOf = (url) => {
  const m = /^https?:\/\/[^/?#]+(\/[^?#]*)?/i.exec(String(url || ''));
  return m ? (m[1] || '/').replace(/\/+$/, '') || '/' : null;
};

/**
 * In-app browser for pages we trust: payment checkout and the chat widget.
 * `returnPaths`: when the page navigates to one of these paths (the website's own callback
 * pages), the app takes over instead of loading them — see onReturn screens.
 * Links a web page can't open (bank apps, USSD dial, phone, email, WhatsApp) go to the phone.
 */
export default function WebPage({ route, navigation }) {
  const { colors } = useTheme();
  const { url, returnPaths = [], onReturn } = route.params || {};
  const [loading, setLoading] = useState(true);
  const returned = useRef(false);

  // Returns true when the app took over (the WebView must not load the page).
  const takeOver = (target) => {
    const path = pathOf(target);
    if (path == null || returned.current || !onReturn || !returnPaths.includes(path)) return false;
    returned.current = true;
    navigation.replace(onReturn.screen, { ...onReturn.params, returnedTo: path, url: target });
    return true;
  };

  const intercept = (req) => {
    const target = req.url || '';
    if (/^(about:|data:|blob:|javascript:)/i.test(target)) return true;
    if (!/^https?:/i.test(target)) {
      // intent://, tel:, mailto:, whatsapp:, bank app schemes…
      if (req.isTopFrame !== false) openOutside(target);
      return false;
    }
    return !takeOver(target);
  };

  return (
    // The page's own buttons (Pay, Cancel) often sit at the bottom: keep them above the
    // system navigation bar.
    <SafeAreaView
      edges={['bottom', 'left', 'right']}
      style={{ flex: 1, backgroundColor: colors.bg }}
    >
      <WebView
        source={{ uri: url }}
        onShouldStartLoadWithRequest={intercept}
        // Some redirects don't pass through onShouldStartLoadWithRequest on Android.
        onNavigationStateChange={(s) => takeOver(s.url)}
        onLoadEnd={() => setLoading(false)}
        javaScriptEnabled
        domStorageEnabled
        setSupportMultipleWindows={false}
        originWhitelist={['*']}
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
    </SafeAreaView>
  );
}

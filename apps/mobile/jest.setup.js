// Native modules the tests don't have: simple in-memory stand-ins.
jest.mock('react-native-keychain', () => {
  const store = new Map();
  return {
    ACCESSIBLE: { WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'x', WHEN_PASSCODE_SET_THIS_DEVICE_ONLY: 'p' },
    ACCESS_CONTROL: { BIOMETRY_CURRENT_SET: 'b' },
    getSupportedBiometryType: jest.fn(async () => null),
    hasGenericPassword: jest.fn(async (o = {}) => store.has(o.service || 'default')),
    setGenericPassword: jest.fn(async (u, p, o = {}) => {
      store.set(o.service || 'default', { username: u, password: p });
      return true;
    }),
    getGenericPassword: jest.fn(async (o = {}) => store.get(o.service || 'default') || false),
    resetGenericPassword: jest.fn(async (o = {}) => store.delete(o.service || 'default')),
    __store: store,
  };
});
jest.mock('react-native-config', () => ({ API_URL: 'http://localhost:4000', APP_ENV: 'test' }));
jest.mock('@react-native-community/netinfo', () => ({
  addEventListener: jest.fn(() => jest.fn()),
  fetch: jest.fn(async () => ({ isConnected: true })),
}));

require('react-native-gesture-handler/jestSetup');
jest.mock(
  'react-native-safe-area-context',
  () => require('react-native-safe-area-context/jest/mock').default,
);
jest.mock('@react-native-async-storage/async-storage', () => {
  const data = new Map();
  return {
    __esModule: true,
    default: {
      getItem: jest.fn(async (k) => (data.has(k) ? data.get(k) : null)),
      setItem: jest.fn(async (k, v) => void data.set(k, v)),
      removeItem: jest.fn(async (k) => void data.delete(k)),
    },
  };
});
global.IS_REACT_ACT_ENVIRONMENT = true;
jest.mock('@react-native-clipboard/clipboard', () => ({ setString: jest.fn() }));
jest.mock('react-native-webview', () => {
  const React = require('react');
  const { View } = require('react-native');
  // Tests drive navigation by calling onShouldStartLoadWithRequest on this stub.
  const WebView = (props) => React.createElement(View, { testID: 'webview', ...props });
  return { WebView, default: WebView };
});
// Push: notifee shows notifications and asks for permission; Firebase gives the token.
jest.mock('@notifee/react-native', () => {
  const settings = { authorizationStatus: 0 };
  return {
    __esModule: true,
    AuthorizationStatus: { NOT_DETERMINED: -1, DENIED: 0, AUTHORIZED: 1, PROVISIONAL: 2 },
    AndroidImportance: { DEFAULT: 3, HIGH: 4 },
    EventType: { PRESS: 1 },
    __settings: settings,
    default: {
      createChannel: jest.fn(async (c) => c.id),
      getNotificationSettings: jest.fn(async () => ({ ...settings })),
      requestPermission: jest.fn(async () => {
        settings.authorizationStatus = 1;
        return { ...settings };
      }),
      displayNotification: jest.fn(async () => 'n1'),
      onForegroundEvent: jest.fn(() => jest.fn()),
      getInitialNotification: jest.fn(async () => null),
    },
  };
});
jest.mock('@react-native-firebase/messaging', () => ({
  getMessaging: jest.fn(() => ({})),
  getToken: jest.fn(async () => 'fcm-test-token-0123456789abcdefghij'),
  getAPNSToken: jest.fn(async () => 'a'.repeat(64)),
  onTokenRefresh: jest.fn(() => jest.fn()),
  onMessage: jest.fn(() => jest.fn()),
  onNotificationOpenedApp: jest.fn(() => jest.fn()),
  getInitialNotification: jest.fn(async () => null),
}));

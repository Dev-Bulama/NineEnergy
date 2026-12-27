import { createElement } from 'react';
import { AppRegistry } from 'react-native';
import { installMockFetch } from './mockApi';
import * as Keychain from './stubs/keychain';

/**
 * Screenshot preview: the real app screens rendered by react-native-web against demo data.
 * URL: /?screen=Wallet&params={"reference":"NE-1"}&theme=light&signedOut=1
 */
const q = new URLSearchParams(window.location.search);
const state = JSON.parse(q.get('state') || '{}');
window.__PREVIEW__ = {
  ...state,
  prefs: { 'pref.theme': JSON.stringify(q.get('theme') || 'dark'), ...state.prefs },
};
installMockFetch(state);

async function start() {
  if (state.appLock)
    await Keychain.setGenericPassword('unlock', 'preview', {
      service: 'com.thenineenergy.app.unlock',
    });
  if (q.get('signedOut'))
    await Keychain.resetGenericPassword({ service: 'com.thenineenergy.app.tokens' });
  const { default: App } = await import('../App');
  const { navigationRef } = await import('../src/navigation');
  const screen = q.get('screen');
  if (screen) {
    const params = JSON.parse(q.get('params') || 'null') || undefined;
    const go = () => {
      if (!navigationRef.isReady()) return setTimeout(go, 50);
      navigationRef.navigate(screen, params);
      setTimeout(() => (window.__READY__ = true), 600);
    };
    go();
  } else setTimeout(() => (window.__READY__ = true), 800);
  const Root = () => createElement(App);
  AppRegistry.registerComponent('preview', () => Root);
  AppRegistry.runApplication('preview', { rootTag: document.getElementById('root') });
}
start();

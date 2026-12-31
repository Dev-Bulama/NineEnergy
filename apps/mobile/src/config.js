import Config from 'react-native-config';
import { version } from '../package.json';

/** Per-build settings (react-native-config reads .env.development / .env.staging / .env.production). */
/**
 * The server this build was made for (the live site). The app always asks it which server to
 * use (admin › settings › Mobile app server), so the admin can point apps at a test server.
 */
export const HOME_URL = (Config.API_URL || 'https://thenineenergy.com').replace(/\/+$/, '');
// The server in use: HOME_URL unless the admin sent the apps elsewhere (src/lib/server.js).
export let API_URL = HOME_URL;
export let API_BASE = `${API_URL}/api/v1`;
export function setApiUrl(url) {
  API_URL = String(url || HOME_URL).replace(/\/+$/, '');
  API_BASE = `${API_URL}/api/v1`;
}
export const APP_ENV = Config.APP_ENV || 'production';
export const APP_VERSION = version;

/** Store pages for "Update now". The App Store id is only known once the listing exists. */
export const STORE_URL = {
  android:
    Config.ANDROID_STORE_URL ||
    'https://play.google.com/store/apps/details?id=com.thenineenergy.app',
  ios: Config.IOS_STORE_URL || null,
};

import Config from 'react-native-config';
import { version } from '../package.json';

/** Per-build settings (react-native-config reads .env.development / .env.staging / .env.production). */
export const API_URL = (Config.API_URL || 'https://safiyadanchadi.com.ng').replace(/\/+$/, '');
export const API_BASE = `${API_URL}/api/v1`;
export const APP_ENV = Config.APP_ENV || 'production';
export const APP_VERSION = version;

/** Store pages for "Update now". The App Store id is only known once the listing exists. */
export const STORE_URL = {
  android:
    Config.ANDROID_STORE_URL ||
    'https://play.google.com/store/apps/details?id=com.thenineenergy.app',
  ios: Config.IOS_STORE_URL || null,
};

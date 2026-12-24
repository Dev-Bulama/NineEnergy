import * as Keychain from 'react-native-keychain';

/**
 * Secrets live in the iOS Keychain / Android Keystore, never in AsyncStorage.
 * - tokens: access + refresh token
 * - device: a random id for this install (X-Device-Id; trusted-device and session lists)
 * - trust: the "remember this device" token from two-step sign-in
 */
const opts = (service) => ({
  service: `com.thenineenergy.app.${service}`,
  accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
});

/**
 * Some phones can't read an entry back (Keystore keys lost after a system update, a backup
 * restored onto a new phone, a manufacturer bug). Treat that as "nothing saved" and wipe the
 * broken entry: the customer signs in again instead of the app hanging at start-up.
 */
async function read(service) {
  try {
    const r = await Keychain.getGenericPassword(opts(service));
    return r ? r.password : null;
  } catch {
    await clear(service);
    return null;
  }
}
async function write(service, value) {
  try {
    await Keychain.setGenericPassword(service, value, opts(service));
  } catch {
    // Not saved: this session still works; the customer signs in again next launch.
  }
}
async function clear(service) {
  try {
    await Keychain.resetGenericPassword(opts(service));
  } catch {
    // nothing to remove
  }
}

export async function getTokens() {
  const raw = await read('tokens');
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
export const setTokens = (t) => write('tokens', JSON.stringify(t));
export const clearTokens = () => clear('tokens');

export const getTrustToken = () => read('trust');
export const setTrustToken = (t) => write('trust', t);

let deviceId = null;
export async function getDeviceId() {
  if (deviceId) return deviceId;
  deviceId = await read('device');
  if (!deviceId) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    deviceId = Array.from(
      { length: 32 },
      () => chars[Math.floor(Math.random() * chars.length)],
    ).join('');
    await write('device', deviceId);
  }
  return deviceId;
}

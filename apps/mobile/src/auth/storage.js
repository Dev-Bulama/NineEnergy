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

async function read(service) {
  const r = await Keychain.getGenericPassword(opts(service));
  return r ? r.password : null;
}
const write = (service, value) => Keychain.setGenericPassword(service, value, opts(service));
const clear = (service) => Keychain.resetGenericPassword(opts(service));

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

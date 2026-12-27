// The preview signs in with fake tokens held in memory.
const store = new Map([
  [
    'com.thenineenergy.app.tokens',
    JSON.stringify({ accessToken: 'preview', refreshToken: 'preview' }),
  ],
]);
export const ACCESSIBLE = {
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'u',
  WHEN_PASSCODE_SET_THIS_DEVICE_ONLY: 'p',
};
export const ACCESS_CONTROL = { BIOMETRY_CURRENT_SET: 'b' };
export const BIOMETRY_TYPE = { FINGERPRINT: 'Fingerprint', FACE_ID: 'FaceID' };
export async function setGenericPassword(username, password, o = {}) {
  store.set(o.service, password);
  return true;
}
export async function getGenericPassword(o = {}) {
  // ?state={"appLock":"locked"}: the fingerprint prompt was dismissed, so the lock screen stays.
  if (o.service === 'com.thenineenergy.app.unlock' && window.__PREVIEW__?.appLock === 'locked')
    throw new Error('cancelled');
  return store.has(o.service) ? { username: 'x', password: store.get(o.service) } : false;
}
export async function resetGenericPassword(o = {}) {
  return store.delete(o.service);
}
export async function hasGenericPassword(o = {}) {
  return store.has(o.service);
}
export async function getSupportedBiometryType() {
  return window.__PREVIEW__?.biometry || null;
}
export default {
  ACCESSIBLE,
  ACCESS_CONTROL,
  BIOMETRY_TYPE,
  setGenericPassword,
  getGenericPassword,
  resetGenericPassword,
  hasGenericPassword,
  getSupportedBiometryType,
};

import * as Keychain from 'react-native-keychain';
import { biometryType } from './biometricPin';

/**
 * "Sign in with fingerprint / Face ID": the app opens behind a lock that only the phone's
 * enrolled fingerprints or face open. A random key sits in the Keychain/Keystore behind the
 * biometric check; reading it back is the unlock. Enrolling a new finger or face wipes it,
 * so the customer then signs in with their password once.
 */
const SERVICE = 'com.thenineenergy.app.unlock';
/** Away longer than this, and the app locks again when it comes back. */
export const LOCK_AFTER_MS = 2 * 60_000;

export async function appLockEnabled() {
  try {
    return Boolean(await Keychain.hasGenericPassword({ service: SERVICE }));
  } catch {
    return false;
  }
}

/** Ask for the fingerprint / face; true when it matched. */
export async function unlockWithBiometrics(title = 'Unlock The Nine Energy') {
  try {
    const r = await Keychain.getGenericPassword({
      service: SERVICE,
      accessControl: Keychain.ACCESS_CONTROL.BIOMETRY_CURRENT_SET,
      authenticationPrompt: { title, cancel: 'Cancel' },
    });
    return Boolean(r);
  } catch {
    return false;
  }
}

/** Turns the lock on after one successful scan. Resolves to false if the scan didn't pass. */
export async function enableAppLock() {
  if (!(await biometryType())) {
    throw new Error('Add a fingerprint or face in your phone’s settings first.');
  }
  const key = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join(
    '',
  );
  await Keychain.setGenericPassword('unlock', key, {
    service: SERVICE,
    accessControl: Keychain.ACCESS_CONTROL.BIOMETRY_CURRENT_SET,
    accessible: Keychain.ACCESSIBLE.WHEN_PASSCODE_SET_THIS_DEVICE_ONLY,
  });
  if (await unlockWithBiometrics('Turn on fingerprint sign-in')) return true;
  await disableAppLock();
  return false;
}

export async function disableAppLock() {
  try {
    await Keychain.resetGenericPassword({ service: SERVICE });
  } catch {
    // nothing stored
  }
}

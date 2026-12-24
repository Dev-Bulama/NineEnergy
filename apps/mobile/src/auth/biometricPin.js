import * as Keychain from 'react-native-keychain';

/**
 * "Pay with fingerprint / Face ID". The server always needs the 4-digit PIN; when the
 * customer turns this on, the app keeps the PIN in the Keychain/Keystore behind the
 * device's biometric lock (only readable after a successful fingerprint or face scan, and
 * wiped if the enrolled fingers/faces change). Never stored anywhere else.
 */
const SERVICE = 'com.thenineenergy.app.pin';

/** 'FaceID' | 'TouchID' | 'Fingerprint' | 'Face' | 'Iris' | null */
export async function biometryType() {
  try {
    return (await Keychain.getSupportedBiometryType()) || null;
  } catch {
    return null;
  }
}

export const biometryLabel = (type) =>
  type === 'FaceID' || type === 'Face'
    ? 'Face ID'
    : type === 'TouchID'
      ? 'Touch ID'
      : 'fingerprint';

export async function hasBiometricPin() {
  try {
    return Boolean(await Keychain.hasGenericPassword({ service: SERVICE }));
  } catch {
    return false;
  }
}

export async function saveBiometricPin(pin) {
  await Keychain.setGenericPassword('pin', pin, {
    service: SERVICE,
    accessControl: Keychain.ACCESS_CONTROL.BIOMETRY_CURRENT_SET,
    accessible: Keychain.ACCESSIBLE.WHEN_PASSCODE_SET_THIS_DEVICE_ONLY,
  });
}

/** Ask for the fingerprint / face; resolves to the PIN, or null if cancelled or unavailable. */
export async function readBiometricPin(prompt = 'Confirm payment') {
  try {
    const r = await Keychain.getGenericPassword({
      service: SERVICE,
      accessControl: Keychain.ACCESS_CONTROL.BIOMETRY_CURRENT_SET,
      authenticationPrompt: { title: prompt, cancel: 'Use PIN' },
    });
    return r ? r.password : null;
  } catch {
    return null;
  }
}

export async function clearBiometricPin() {
  try {
    await Keychain.resetGenericPassword({ service: SERVICE });
  } catch {
    // nothing stored
  }
}

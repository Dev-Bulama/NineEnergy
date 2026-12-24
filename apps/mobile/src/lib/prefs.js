import AsyncStorage from '@react-native-async-storage/async-storage';

/** Non-secret preferences (theme, onboarding seen). Secrets go in auth/storage.js. */
export async function getPref(key, fallback = null) {
  try {
    const v = await AsyncStorage.getItem(`pref.${key}`);
    return v === null ? fallback : JSON.parse(v);
  } catch {
    return fallback;
  }
}

export async function setPref(key, value) {
  try {
    await AsyncStorage.setItem(`pref.${key}`, JSON.stringify(value));
  } catch {
    // A preference that fails to save is not worth interrupting the user for.
  }
}

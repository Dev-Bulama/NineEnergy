import { Platform } from 'react-native';
import notifee, { AndroidImportance, AuthorizationStatus, EventType } from '@notifee/react-native';
import {
  getAPNSToken,
  getInitialNotification,
  getMessaging,
  getToken,
  onMessage,
  onNotificationOpenedApp,
  onTokenRefresh,
} from '@react-native-firebase/messaging';
import { api } from '../api/client';
import { getPref, setPref } from '../lib/prefs';
import { openLink } from '../lib/openLink';

/**
 * Push notifications. The server decides what to send (it follows each customer's
 * notification settings) and only sends to phones that are signed in. Firebase only carries
 * the message on Android; on iPhone it just hands us Apple's push token.
 * If the Firebase config file was not in the build, everything here quietly does nothing.
 */

export const CHANNELS = [
  { id: 'account', name: 'Purchases and wallet', importance: AndroidImportance.HIGH },
  { id: 'security', name: 'Security alerts', importance: AndroidImportance.HIGH },
  { id: 'offers', name: 'Offers and news', importance: AndroidImportance.DEFAULT },
];

export const channelFor = (category) =>
  category === 'promotions' ? 'offers' : category === 'security' ? 'security' : 'account';

let messaging;
function fcm() {
  if (messaging !== undefined) return messaging;
  try {
    messaging = getMessaging();
  } catch {
    messaging = null; // no google-services.json / GoogleService-Info.plist in this build
  }
  return messaging;
}

export async function createChannels() {
  if (Platform.OS !== 'android') return;
  for (const c of CHANNELS) await notifee.createChannel({ ...c, sound: 'default' }).catch(() => {});
}

const granted = (s) =>
  s?.authorizationStatus === AuthorizationStatus.AUTHORIZED ||
  s?.authorizationStatus === AuthorizationStatus.PROVISIONAL;

/** Has the customer allowed notifications for this app? */
export async function pushAllowed() {
  return granted(await notifee.getNotificationSettings().catch(() => null));
}

/** Ask the system for permission (shows the OS dialog the first time). */
export async function askPermission() {
  const s = await notifee.requestPermission().catch(() => null);
  await setPref('pushAsked', '1');
  return granted(s);
}

export const pushAsked = async () => (await getPref('pushAsked')) === '1';

/** Send this phone's push token to the server. Safe to call on every launch. */
export async function registerToken() {
  const m = fcm();
  if (!m || !(await pushAllowed())) return false;
  try {
    const token = Platform.OS === 'ios' ? await getAPNSToken(m) : await getToken(m);
    if (!token) return false;
    await api('/account/push-token', {
      method: 'PUT',
      body: { token, platform: Platform.OS === 'ios' ? 'ios' : 'android' },
    });
    return true;
  } catch {
    return false; // tried again on the next launch or token refresh
  }
}

const linkOf = (data) => (typeof data?.link === 'string' && data.link) || null;
const openFrom = (data) => {
  const link = linkOf(data);
  if (link) openLink(link);
};

/**
 * While signed in: keep the token current, show pushes that arrive while the app is open,
 * and open the right screen when one is tapped. Returns a function that stops listening.
 */
export function startPush() {
  const m = fcm();
  const subs = [];
  if (m) {
    subs.push(onTokenRefresh(m, () => registerToken()));
    // The system doesn't show pushes while the app is open, so show them here.
    subs.push(
      onMessage(m, async (msg) => {
        const n = msg.notification || {};
        await notifee
          .displayNotification({
            title: n.title,
            body: n.body,
            data: msg.data || {},
            android: {
              channelId: channelFor(msg.data?.category),
              smallIcon: 'ic_notification',
              color: '#FBBC04',
              pressAction: { id: 'default' },
            },
          })
          .catch(() => {});
      }),
    );
    subs.push(onNotificationOpenedApp(m, (msg) => openFrom(msg?.data)));
    getInitialNotification(m)
      .then((msg) => openFrom(msg?.data))
      .catch(() => {});
  }
  subs.push(
    notifee.onForegroundEvent(({ type, detail }) => {
      if (type === EventType.PRESS) openFrom(detail.notification?.data);
    }),
  );
  notifee
    .getInitialNotification()
    .then((n) => openFrom(n?.notification?.data))
    .catch(() => {});
  return () => subs.forEach((u) => typeof u === 'function' && u());
}

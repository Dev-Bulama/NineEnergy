// Browser preview: notifications are "not asked yet" only when a shot asks for the prompt.
export const AuthorizationStatus = { NOT_DETERMINED: -1, DENIED: 0, AUTHORIZED: 1, PROVISIONAL: 2 };
export const AndroidImportance = { DEFAULT: 3, HIGH: 4 };
export const EventType = { PRESS: 1 };
const status = () => (window.__PREVIEW__?.pushPrompt ? -1 : 1);
export default {
  createChannel: async (c) => c.id,
  getNotificationSettings: async () => ({ authorizationStatus: status() }),
  requestPermission: async () => ({ authorizationStatus: 1 }),
  displayNotification: async () => 'preview',
  onForegroundEvent: () => () => {},
  getInitialNotification: async () => null,
};

// Browser preview: Firebase messaging does nothing.
const off = () => () => {};
export const getMessaging = () => ({});
export const getToken = async () => 'preview-token-0000000000000000';
export const getAPNSToken = async () => null;
export const onTokenRefresh = off;
export const onMessage = off;
export const onNotificationOpenedApp = off;
export const getInitialNotification = async () => null;

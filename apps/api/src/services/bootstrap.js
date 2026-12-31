import { chatUrlFrom } from '../content/scripts.js';

export const appServerUrl = (s) => (s?.useTest && s.testUrl ? s.testUrl : s?.liveUrl || null);

/** Shape of GET /bootstrap (also embedded in HTML for the first render). */
export function bootstrapPayload(settings) {
  return {
    contentVersion: Number(settings['content.version'] ?? 1),
    maintenance: Boolean(settings['maintenance.enabled']),
    maintenanceMessage: settings['maintenance.enabled']
      ? settings['maintenance.message'] || ''
      : '',
    features: {
      ...(settings.features ?? {}),
      withdrawals: Boolean(settings['withdrawals.enabled']),
      goldStars: Boolean(settings['goldStars.enabled']),
    },
    minAppVersion: settings['app.minVersion'] ?? {},
    // Where the mobile apps should be (null: stay on this server).
    appServer: { url: appServerUrl(settings['app.server']) },
    // Where the apps' chat button goes (null: the Contact/Support screens instead).
    chat: { url: chatUrlFrom(settings.chat) },
    site: {
      name: settings['site.name'],
      tagline: settings['site.tagline'],
      timezone: settings['site.timezone'],
      currency: settings['site.currency'],
      contact: settings['site.contact'] ?? {},
      social: settings['site.social'] ?? {},
    },
  };
}

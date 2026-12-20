/** Shape of GET /bootstrap (also embedded in HTML for the first render). */
export function bootstrapPayload(settings) {
  return {
    contentVersion: Number(settings['content.version'] ?? 1),
    maintenance: Boolean(settings['maintenance.enabled']),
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

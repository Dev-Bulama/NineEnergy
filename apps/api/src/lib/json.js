/**
 * JSON columns are always returned as text (mysql2 `jsonStrings`, and MariaDB stores JSON as
 * LONGTEXT), so values are parsed exactly once here. Objects are passed through for safety.
 */
export function parseJson(value, fallback = null) {
  if (value == null) return fallback;
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

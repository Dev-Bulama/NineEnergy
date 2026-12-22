/**
 * Database connection failures: the server is unreachable, dropped the connection, or refused
 * it. These are retryable from the client's point of view (503), unlike a bad query (500).
 */
const CONNECTION_CODES = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'EPIPE',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'PROTOCOL_CONNECTION_LOST',
  'PROTOCOL_SEQUENCE_TIMEOUT',
  'ER_CON_COUNT_ERROR',
  'ER_TOO_MANY_USER_CONNECTIONS',
  'ER_ACCESS_DENIED_ERROR',
  'ER_BAD_DB_ERROR',
  'ER_SERVER_SHUTDOWN',
]);

/** The database answers but its tables are missing or old: migrations have not been run. */
const SCHEMA_CODES = new Set(['ER_NO_SUCH_TABLE', 'ER_BAD_FIELD_ERROR', 'ER_BAD_TABLE_ERROR']);
export const isSchemaMissing = (err) => SCHEMA_CODES.has(err?.code);

/** "[ER_NO_SUCH_TABLE]" for log messages: hosting log viewers often show only the message. */
export const errTag = (err) => (err?.code || err?.name ? ` [${err.code || err.name}]` : '');

export function isDbUnavailable(err) {
  if (!err) return false;
  if (CONNECTION_CODES.has(err.code)) return true;
  // knex: "Knex: Timeout acquiring a connection. The pool is probably full."
  if (err.name === 'KnexTimeoutError') return true;
  return false;
}

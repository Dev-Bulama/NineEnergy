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

export function isDbUnavailable(err) {
  if (!err) return false;
  if (CONNECTION_CODES.has(err.code)) return true;
  // knex: "Knex: Timeout acquiring a connection. The pool is probably full."
  if (err.name === 'KnexTimeoutError') return true;
  return false;
}

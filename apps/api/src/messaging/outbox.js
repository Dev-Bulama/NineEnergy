/**
 * In-memory outbox used by the `capture` mail/SMS drivers in development and tests.
 * It lets you (and the e2e suite) read OTP codes without a real SMTP/SMS provider.
 * Never used in production (env.js refuses `capture` there).
 */
const MAX = 200;
const messages = [];

export function capture(msg) {
  messages.unshift({ ...msg, id: messages.length + 1, at: new Date().toISOString() });
  if (messages.length > MAX) messages.length = MAX;
}

export function listOutbox({ to, channel } = {}) {
  return messages.filter((m) => (!to || m.to === to) && (!channel || m.channel === channel));
}

export function clearOutbox() {
  messages.length = 0;
}

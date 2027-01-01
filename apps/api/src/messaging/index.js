import nodemailer from 'nodemailer';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { capture } from './outbox.js';
import { TEMPLATES } from './templates.js';
import { getIntegrationCached } from '../integrations/store.js';

let transporter;
let transporterKey = '';
/** SMTP settings from Admin › Integrations, falling back to the SMTP_* env vars. */
async function smtp() {
  const cfg = logDb ? await getIntegrationCached(logDb, 'smtp') : null;
  const c =
    cfg?.enabled && cfg.public.host
      ? {
          host: cfg.public.host,
          port: Number(cfg.public.port) || 587,
          user: cfg.public.user,
          pass: cfg.secrets.password,
          from: cfg.public.from,
        }
      : {
          host: env.SMTP_HOST,
          port: env.SMTP_PORT,
          user: env.SMTP_USER,
          pass: env.SMTP_PASSWORD,
          from: env.SMTP_FROM,
        };
  const key = JSON.stringify(c);
  if (!transporter || key !== transporterKey) {
    transporter = smtpTransport(c);
    transporterKey = key;
  }
  return { transporter, from: c.from };
}

export const smtpTransport = (c) =>
  nodemailer.createTransport({
    host: c.host,
    port: c.port,
    secure: Number(c.port) === 465,
    auth: c.user ? { user: c.user, pass: c.pass } : undefined,
  });

async function termii() {
  const cfg = logDb ? await getIntegrationCached(logDb, 'termii') : null;
  if (cfg?.enabled && cfg.secrets.apiKey)
    return {
      apiKey: cfg.secrets.apiKey,
      senderId: cfg.public.senderId || env.TERMII_SENDER_ID,
      baseUrl: cfg.public.baseUrl || env.TERMII_BASE_URL,
    };
  return {
    apiKey: env.TERMII_API_KEY,
    senderId: env.TERMII_SENDER_ID,
    baseUrl: env.TERMII_BASE_URL,
  };
}
let logDb = null;

/** Write each email/SMS outcome to `message_log` (masked recipient, no content). */
export function useMessageLog(db) {
  logDb = db;
}

export function maskRecipient(to) {
  const v = String(to || '');
  if (v.includes('@')) {
    const [local, domain] = v.split('@');
    return `${local.slice(0, 2)}***@${domain}`.slice(0, 80);
  }
  return v.length > 6 ? `${v.slice(0, 4)}${'*'.repeat(v.length - 7)}${v.slice(-3)}` : '***';
}

export function record(channel, to, template, status, { error, broadcastId } = {}) {
  if (!logDb) return;
  logDb('message_log')
    .insert({
      channel,
      recipient: maskRecipient(to),
      template: String(template).slice(0, 40),
      status,
      error: error ? String(error).slice(0, 255) : null,
      broadcast_id: broadcastId || null,
    })
    .catch((err) => logger.warn({ err: err.message }, 'message log write failed'));
}

/**
 * Can email go out right now? True for the capture/log drivers; with SMTP, signs in to the
 * mail server (Admin › Integrations › SMTP or the SMTP_* env vars).
 */
export async function mailReady() {
  if (env.mailDriver !== 'smtp') return true;
  try {
    const mail = await smtp();
    if (!mail.from) return false;
    await mail.transporter.verify();
    return true;
  } catch {
    return false;
  }
}

/** Send an email from a template. Failures are logged (without content) and rethrown. */
export async function sendEmail(to, template, vars, { broadcastId } = {}) {
  const msg = TEMPLATES[template]({ appUrl: env.APP_URL, ...vars });
  if (env.mailDriver === 'capture') {
    record('email', to, template, 'captured', { broadcastId });
    return capture({ channel: 'email', to, template, ...msg });
  }
  if (env.mailDriver === 'log') {
    record('email', to, template, 'logged', { broadcastId });
    return logger.info({ to, template }, 'email (log driver, not sent)');
  }
  try {
    const mail = await smtp();
    await mail.transporter.sendMail({
      from: mail.from,
      to,
      subject: msg.subject,
      text: msg.text,
      html: msg.html,
    });
    record('email', to, template, 'sent', { broadcastId });
  } catch (err) {
    record('email', to, template, 'failed', { broadcastId, error: err.code || err.message });
    logger.error({ err: { message: err.message, code: err.code }, template }, 'email send failed');
    throw err;
  }
}

/**
 * Send an SMS via Termii (https://developers.termii.com). `fetchImpl` is injectable for tests.
 */
export async function sendSms(to, template, vars, { fetchImpl = fetch, broadcastId } = {}) {
  const { text } = TEMPLATES[template](vars);
  if (env.smsDriver === 'capture') {
    record('sms', to, template, 'captured', { broadcastId });
    return capture({ channel: 'sms', to, template, text });
  }
  if (env.smsDriver === 'log') {
    record('sms', to, template, 'logged', { broadcastId });
    return logger.info({ to, template }, 'sms (log driver, not sent)');
  }
  let res;
  try {
    const t = await termii();
    res = await fetchImpl(`${t.baseUrl}/api/sms/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: t.apiKey,
        to: to.replace(/^\+/, ''),
        from: t.senderId,
        sms: text,
        type: 'plain',
        channel: 'dnd', // delivers OTPs to DND-registered numbers
      }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    record('sms', to, template, 'failed', { broadcastId, error: err.name || 'network error' });
    throw err;
  }
  if (!res.ok) {
    record('sms', to, template, 'failed', { broadcastId, error: `HTTP ${res.status}` });
    logger.error({ status: res.status, template }, 'sms send failed');
    throw new Error(`SMS provider returned ${res.status}`);
  }
  record('sms', to, template, 'sent', { broadcastId });
}

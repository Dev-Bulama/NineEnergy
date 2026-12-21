import nodemailer from 'nodemailer';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { capture } from './outbox.js';
import { TEMPLATES } from './templates.js';

let transporter;
function smtp() {
  transporter ??= nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
  });
  return transporter;
}

/** Send an email from a template. Failures are logged (without content) and rethrown. */
export async function sendEmail(to, template, vars) {
  const msg = TEMPLATES[template]({ appUrl: env.APP_URL, ...vars });
  if (env.mailDriver === 'capture') return capture({ channel: 'email', to, template, ...msg });
  if (env.mailDriver === 'log')
    return logger.info({ to, template }, 'email (log driver, not sent)');
  try {
    await smtp().sendMail({
      from: env.SMTP_FROM,
      to,
      subject: msg.subject,
      text: msg.text,
      html: msg.html,
    });
  } catch (err) {
    logger.error({ err: { message: err.message, code: err.code }, template }, 'email send failed');
    throw err;
  }
}

/**
 * Send an SMS via Termii (https://developers.termii.com). `fetchImpl` is injectable for tests.
 */
export async function sendSms(to, template, vars, { fetchImpl = fetch } = {}) {
  const { text } = TEMPLATES[template](vars);
  if (env.smsDriver === 'capture') return capture({ channel: 'sms', to, template, text });
  if (env.smsDriver === 'log') return logger.info({ to, template }, 'sms (log driver, not sent)');
  const res = await fetchImpl(`${env.TERMII_BASE_URL}/api/sms/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: env.TERMII_API_KEY,
      to: to.replace(/^\+/, ''),
      from: env.TERMII_SENDER_ID,
      sms: text,
      type: 'plain',
      channel: 'dnd', // delivers OTPs to DND-registered numbers
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    logger.error({ status: res.status, template }, 'sms send failed');
    throw new Error(`SMS provider returned ${res.status}`);
  }
}

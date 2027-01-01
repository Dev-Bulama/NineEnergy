import { APP_NAME, APP_TAGLINE } from '@nine/shared';

const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );

/** Branded dark/yellow HTML email, table-based for mail clients. */
function layout({ title, intro, code, button, outro, appUrl }) {
  const codeBlock = code
    ? `<tr><td align="center" style="padding:8px 0 20px"><div style="display:inline-block;padding:14px 28px;border-radius:12px;background:#151515;border:1px solid #333;font:700 32px/1 'Courier New',monospace;letter-spacing:8px;color:#FBBC04">${esc(code)}</div></td></tr>`
    : '';
  const buttonBlock = button
    ? `<tr><td align="center" style="padding:8px 0 20px"><a href="${esc(button.url)}" style="display:inline-block;padding:14px 28px;border-radius:999px;background:#FBBC04;color:#050505;font:700 16px Arial,sans-serif;text-decoration:none">${esc(button.label)}</a></td></tr>`
    : '';
  return `<!doctype html><html><body style="margin:0;background:#050505;padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" style="max-width:560px;background:#0E0E0E;border:1px solid #262626;border-radius:16px" cellpadding="0" cellspacing="0">
<tr><td style="padding:28px 28px 8px"><a href="${esc(appUrl)}" style="text-decoration:none"><img src="${esc(appUrl)}/brand/icon-192.png" width="40" height="40" alt="" style="vertical-align:middle"> <span style="font:800 18px Arial,sans-serif;color:#fff;vertical-align:middle">THE NINE <span style="color:#FBBC04">ENERGY</span></span></a></td></tr>
<tr><td style="padding:12px 28px 4px;font:700 22px Arial,sans-serif;color:#fff">${esc(title)}</td></tr>
<tr><td style="padding:4px 28px 16px;font:15px/1.6 Arial,sans-serif;color:#A3A3A3">${esc(intro)}</td></tr>
${codeBlock}${buttonBlock}
<tr><td style="padding:0 28px 24px;font:13px/1.6 Arial,sans-serif;color:#8A8A8A">${esc(outro)}</td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid #262626;font:12px Arial,sans-serif;color:#8A8A8A">${esc(APP_NAME)} · ${esc(APP_TAGLINE)}</td></tr>
</table></td></tr></table></body></html>`;
}

const IGNORE = 'If you didn’t request this, you can ignore this email — your account is safe.';

/**
 * Message templates. Each returns { subject, text, html } for email and { text } for SMS.
 * Codes appear in the message body only; they're never logged.
 */
/** Opening line of an email that couldn't be sent when it was asked for. */
const LATE = 'sorry this is late: our email wasn’t working when you asked.';

export const TEMPLATES = {
  verify_email: ({ code, name, appUrl, expires = '10 minutes', late }) => ({
    subject: `${code} is your ${APP_NAME} verification code`,
    text: `Hi ${name}, ${late ? `${LATE} ` : ''}your ${APP_NAME} email verification code is ${code}. It expires in ${expires}.`,
    html: layout({
      title: 'Verify your email',
      intro: `Hi ${name}, ${late ? `${LATE} ` : ''}enter this code to verify your email address. It expires in ${expires}.`,
      code,
      outro: IGNORE,
      appUrl,
    }),
  }),
  claim_account: ({ code, name, appUrl, expires = '15 minutes', late, link }) => ({
    subject: `${code} is your ${APP_NAME} code to confirm your account`,
    text: `Hi ${name}, welcome back to ${APP_NAME}. ${late ? `${LATE} ` : ''}We've moved to a new, more secure platform. Your code to confirm your account is ${code}. It expires in ${expires}.${link ? ` Enter it here: ${link}` : ''}`,
    html: layout({
      title: 'Welcome back',
      intro: `Hi ${name}, ${late ? `${LATE} ` : ''}we’ve moved to a new, more secure platform. Enter this code to confirm it’s you, then choose a new password. It expires in ${expires}.`,
      code,
      ...(link ? { button: { url: link, label: 'Enter the code' } } : {}),
      outro: IGNORE,
      appUrl,
    }),
  }),
  job_application: ({ name, title, appUrl }) => ({
    subject: `We received your application for ${title}`,
    text: `Hi ${name}, thanks for applying for ${title} at ${APP_NAME}. Our team will review your application and contact you if you're shortlisted.`,
    html: layout({
      title: 'Application received',
      intro: `Hi ${name}, thanks for applying for ${title}. Our team will review your application and contact you if you’re shortlisted.`,
      outro: 'You don’t need to reply to this email.',
      appUrl,
    }),
  }),
  job_application_staff: ({ name, title, appUrl }) => ({
    subject: `New application: ${title}`,
    text: `${name} applied for ${title}. Read it in Admin › Career & Jobs › Applications: ${appUrl}/admin/careers?tab=applications`,
    html: layout({
      title: 'New job application',
      intro: `${name} applied for ${title}.`,
      button: { url: `${appUrl}/admin/careers?tab=applications`, label: 'Open applications' },
      outro: 'CVs are kept on the site, not attached to emails.',
      appUrl,
    }),
  }),
  verify_phone: ({ code }) => ({
    text: `${code} is your ${APP_NAME} phone verification code. Expires in 10 mins. Do not share it.`,
  }),
  login_2fa: ({ code }) => ({
    text: `${code} is your ${APP_NAME} sign-in code. Expires in 10 mins. Never share it with anyone.`,
  }),
  mfa_setup: ({ code }) => ({
    text: `${code} is your ${APP_NAME} two-factor security code. Expires in 10 mins. Do not share it.`,
  }),
  pin_reset: ({ code }) => ({
    text: `${code} is your ${APP_NAME} PIN reset code. Expires in 10 mins. Do not share it.`,
  }),
  password_reset: ({ url, name, appUrl, expires = '30 minutes', late }) => ({
    subject: `Reset your ${APP_NAME} password`,
    text: `Hi ${name}, ${late ? `${LATE} ` : ''}reset your password here (valid for ${expires}): ${url}`,
    html: layout({
      title: 'Reset your password',
      intro: `Hi ${name}, ${late ? `${LATE} ` : ''}we received a request to reset your password. This link is valid for ${expires} and can be used once.`,
      button: { url, label: 'Reset password' },
      outro: IGNORE,
      appUrl,
    }),
  }),
  staff_invite: ({ url, name, inviter, role, appUrl }) => ({
    subject: `You’re invited to the ${APP_NAME} admin console`,
    text: `Hi ${name}, ${inviter || 'an admin'} has invited you to the ${APP_NAME} admin console as ${role || 'a staff member'}. Set your password here (valid for 7 days): ${url}. Then sign in at ${appUrl}/admin and set up two-step sign-in.`,
    html: layout({
      title: 'You’re invited to the admin console',
      intro: `Hi ${name}, ${inviter || 'an admin'} has invited you to the ${APP_NAME} admin console as ${role || 'a staff member'}. Set your password to get started. The link is valid for 7 days and can be used once.`,
      button: { url, label: 'Set your password' },
      outro: `Then sign in at ${appUrl}/admin. You’ll be asked to set up two-step sign-in. If you weren’t expecting this, you can ignore this email.`,
      appUrl,
    }),
  }),
  password_changed: ({ name, appUrl }) => ({
    subject: `Your ${APP_NAME} password was changed`,
    text: `Hi ${name}, your password was just changed and other devices were signed out. If this wasn’t you, contact support immediately.`,
    html: layout({
      title: 'Password changed',
      intro: `Hi ${name}, your password was just changed and your other devices were signed out.`,
      outro: 'If this wasn’t you, reset your password and contact support immediately.',
      appUrl,
    }),
  }),
  wallet_funded: ({ name, amount, balance, reference, appUrl }) => ({
    subject: `${amount} added to your ${APP_NAME} wallet`,
    text: `Hi ${name}, ${amount} has been added to your wallet. New balance: ${balance}. Ref: ${reference}.`,
    html: layout({
      title: `${amount} added to your wallet`,
      intro: `Hi ${name}, your wallet has been funded. New balance: ${balance}. Reference: ${reference}.`,
      button: { url: `${appUrl}/app/wallet`, label: 'View wallet' },
      outro: 'Thanks for choosing The Nine Energy.',
      appUrl,
    }),
  }),
  purchase_success: ({ name, product, beneficiary, amount, reference, token, units, appUrl }) => ({
    subject: token ? `Your ${product} token: ${token}` : `${product} purchase successful`,
    text: token
      ? `${APP_NAME}: ${product} token for ${beneficiary}: ${token}${units ? ` (${units} units)` : ''}. Amount ${amount}. Ref ${reference}.`
      : `Hi ${name}, your ${product} purchase of ${amount} for ${beneficiary} was successful. Ref: ${reference}.`,
    html: layout({
      title: token ? 'Your electricity token' : 'Purchase successful',
      intro: `Hi ${name}, your ${product} purchase of ${amount} for ${beneficiary} was successful.${units ? ` Units: ${units}.` : ''} Reference: ${reference}.`,
      code: token || undefined,
      button: { url: `${appUrl}/app/transactions/${reference}`, label: 'View receipt' },
      outro: 'Thanks for choosing The Nine Energy.',
      appUrl,
    }),
  }),
  purchase_refunded: ({ name, product, beneficiary, amount, reference, reason, appUrl }) => ({
    subject: `${product} purchase refunded`,
    text: `Hi ${name}, your ${product} purchase for ${beneficiary} didn’t go through. ${amount} has been returned to your wallet. Ref: ${reference}.`,
    html: layout({
      title: 'Purchase refunded',
      intro: `Hi ${name}, your ${product} purchase for ${beneficiary} didn’t go through${reason ? ` (${reason})` : ''}. ${amount} has been returned to your wallet. Reference: ${reference}.`,
      button: { url: `${appUrl}/app/transactions/${reference}`, label: 'View details' },
      outro: 'You can try again any time.',
      appUrl,
    }),
  }),
  new_device: ({ name, device, ip, appUrl }) => ({
    subject: `New sign-in to your ${APP_NAME} account`,
    text: `Hi ${name}, your account was signed in from a new device (${device}, IP ${ip}). If this wasn’t you, change your password now.`,
    html: layout({
      title: 'New sign-in',
      intro: `Hi ${name}, your account was just signed in from a new device: ${device} (IP ${ip}).`,
      button: { url: `${appUrl}/app/settings/security`, label: 'Review sessions' },
      outro: 'If this wasn’t you, change your password and sign out other sessions.',
      appUrl,
    }),
  }),
  /** Generic notice for in-app notifications that are also emailed (or texted). */
  notice: ({ title, body, link, cta, appUrl }) => ({
    subject: title,
    text: `${APP_NAME}: ${body}`,
    html: layout({
      title,
      intro: body,
      button: link ? { url: `${appUrl}${link}`, label: cta || 'Open The Nine Energy' } : undefined,
      outro: 'You can change which emails you get in Settings → Notifications.',
      appUrl,
    }),
  }),
};

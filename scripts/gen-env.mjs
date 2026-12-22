/**
 * Make a production environment file with fresh secrets and a strong first-admin password.
 *   node scripts/gen-env.mjs https://staging.thenineenergy.com > staging.env
 * Values only your hosting knows (database, mailbox, home folder) are left as FILL_ME; the app
 * refuses to start while any FILL_ME remains. Keep the output in a password manager, never in
 * Git. Run it once per environment: staging and live must not share secrets.
 */
import crypto from 'node:crypto';

const url = (process.argv[2] || 'https://staging.thenineenergy.com').replace(/\/$/, '');
if (!/^https:\/\/[a-z0-9.-]+$/i.test(url)) {
  console.error('Usage: node scripts/gen-env.mjs https://your-domain');
  process.exit(2);
}
const secret = () => crypto.randomBytes(32).toString('base64');
// No characters that need quoting in an env file or the hPanel panel: letters, digits, hyphens.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
const group = () =>
  Array.from(crypto.randomBytes(5), (b) => ALPHABET[b % ALPHABET.length]).join('');
const password = `${group()}-${group()}-${group()}-${crypto.randomInt(10, 99)}`;
const host = new URL(url).hostname;
const domain = host.replace(/^staging\./, '');

process.stdout.write(`# The Nine Energy: production environment for ${url}
# Generated ${new Date().toISOString().slice(0, 10)}.
# Save as /home/<your-user>/nine-data/.env (File Manager), outside the app folder: the app and
# SSH commands (migrate, seed:prod, preflight) read it there, and redeploys don't touch it.
# Replace every FILL_ME. Keep a copy in a password manager. Never commit this file.

NODE_ENV=production
APP_URL=${url}
CORS_ORIGINS=${url}
TRUST_PROXY=1
LOG_LEVEL=info
AUTO_MIGRATE=on
SCHEDULER=on

# Database (hPanel → Databases → MySQL Databases). Host is usually localhost.
DB_HOST=localhost
DB_PORT=3306
DB_NAME=FILL_ME
DB_USER=FILL_ME
DB_PASSWORD=FILL_ME
DB_SSL=false
DB_ALLOW_PUBLIC_KEY_RETRIEVAL=false
DB_POOL_MAX=5
DB_IDLE_TIMEOUT_MS=10000
DB_CONNECT_TIMEOUT_MS=10000

# Secrets: random, all different. APP_ENCRYPTION_KEY can never change or be lost:
# it decrypts provider keys and electricity tokens. Keep it with your backups' passwords.
APP_ENCRYPTION_KEY=${secret()}
JWT_ACCESS_SECRET=${secret()}
JWT_REFRESH_SECRET=${secret()}
COOKIE_SECRET=${secret()}
CRON_SECRET=${secret()}

# Files outside the app folder (a redeploy can replace the app folder).
# FILL_ME: your hPanel home folder, shown in File Manager, e.g. /home/u123456789
UPLOADS_DIR=FILL_ME/nine-data/uploads
MEDIA_DIR=FILL_ME/nine-data/media

# Email (hPanel → Emails). Use the full mailbox address as SMTP_USER.
MAIL_DRIVER=smtp
SMTP_HOST=smtp.hostinger.com
SMTP_PORT=465
SMTP_USER=FILL_ME
SMTP_PASSWORD=FILL_ME
SMTP_FROM="The Nine Energy <no-reply@${domain}>"

# SMS: Termii keys go in Admin → Settings → Integrations. Until then, verification texts are
# only logged, so turn off "Require phone verification" in Admin → Settings.
SMS_DRIVER=log

# First Super Admin, created by "npm run seed:prod". Remove SUPERADMIN_PASSWORD after the
# first sign-in (the account stays). Use a mailbox you read and your own Nigerian number.
SUPERADMIN_EMAIL=FILL_ME
SUPERADMIN_PHONE=FILL_ME
SUPERADMIN_PASSWORD=${password}

# VTpass, Paystack, Termii and captcha keys are entered in Admin → Settings → Integrations,
# where they are stored encrypted. Nothing to set here.
`);

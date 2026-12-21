# Stage 3 — Auth & accounts

**Status:** ✅ green · **Branch:** `stage/03-auth` → merged to `develop` · **Tag:** `v0.3.0`

## What was built

### Data (migration `20261220000003_identity`)

`users`, `user_profiles`, `roles`, `permissions`, `role_permissions`, `user_roles`,
`user_devices`, `refresh_tokens`, `verification_codes`, `login_history`, `transaction_pins`,
`audit_logs`. All `utf8mb4`, foreign keys, indexes, and `updated_at` set automatically by MySQL.
Users are exposed by a UUID `public_id`; numeric ids never leave the server.

### Security model

| Area            | Implementation                                                                                                                                                                                                                      |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Passwords, PINs | argon2id (OWASP params m=19 MiB, t=2). PINs hashed separately. Same response and similar timing for unknown accounts                                                                                                                |
| Access token    | 15-min HS256 JWT (`jose`), bound to a session; every request also checks the session is live, so "sign out other devices" works immediately                                                                                         |
| Refresh token   | Random 256-bit, stored as sha256, rotated on every use, 30 days ("keep me signed in") or a browser-session cookie. **Replay of a rotated token revokes the whole session** and is audit-logged; a 30 s grace covers multi-tab races |
| Web transport   | httpOnly `SameSite=Lax` cookies (`Secure` in production), refresh cookie scoped to `/api/v1/auth`. Double-submit CSRF token on every cookie-authenticated write, and writes must be JSON                                            |
| Mobile          | `X-Client: mobile` → tokens in the JSON body for Keychain/Keystore, `Authorization: Bearer`, device id from `X-Device-Id`                                                                                                           |
| Lockout         | 5 failed passwords (or 2FA codes) → 15-min lock; 5 wrong PINs → 30-min PIN lock. Both are settings (`auth.lockout`, `auth.pinLockout`)                                                                                              |
| Rate limits     | Per IP on login, signup, OTP, forgot-password, refresh and sensitive changes                                                                                                                                                        |
| CAPTCHA         | Cloudflare Turnstile on signup and on login after 3 recent failures, **only when `TURNSTILE_*` keys are set** (CSP opens for it automatically)                                                                                      |
| 2FA             | TOTP (secret AES-256-GCM encrypted, QR + manual key, codes can't be replayed) or SMS codes; 10 single-use recovery codes; "trust this device for 30 days"                                                                           |
| Codes           | 6-digit, HMAC-hashed, 10-min expiry, 5 attempts, 60 s resend cooldown, 5 per hour                                                                                                                                                   |
| RBAC            | System roles (super_admin, admin, finance, support, content_manager, customer) and 23 permissions; `requireStaff` + `requirePermission(...)` middleware; staff must enrol 2FA before using `/admin` (`auth.staffRequire2fa`)        |
| Audit           | Staff sign-ins, refresh-token reuse, password/PIN/2FA changes, session revokes, recovery-code use                                                                                                                                   |
| Logs            | Redaction extended to codes, tokens, PINs, passwords, CSRF and trust headers, and `Set-Cookie`                                                                                                                                      |

### API (`/api/v1`)

- `auth/`: `csrf`, `config`, `signup`, `login`, `2fa/verify`, `2fa/resend`, `refresh`, `logout`, `me`,
  `verify/{email,phone}` (+ `/send`), `password/forgot`, `password/reset`
- `account/`: `password`, `sessions` (list, revoke one, revoke others), `login-history`,
  `2fa/totp/setup|enable`, `2fa/sms/send|enable`, `2fa/disable`, `2fa/recovery-codes`,
  `pin` (set, change), `pin/reset/send`, `pin/reset`
- `admin/`: `me`, `audit-logs` (staff only, per permission)
- `dev/outbox`: **dev/test only** (not mounted in production, covered by a test)

### Messaging

- Mail goes through nodemailer (hPanel SMTP), with branded dark/yellow HTML templates.
- SMS goes through Termii (DND route for OTPs).
- In dev/test a `capture` driver keeps messages in memory so you can read codes at
  `/api/v1/dev/outbox`. The app refuses to start in production with `capture`, or without its
  secrets.

### Web

- Pages: `/login`, `/signup`, `/verify`, `/forgot-password`, `/reset-password`, `/admin/login`.
  They use a split layout: a brand panel on desktop and the form alone on mobile.
- Signed in: `/app` (welcome page and setup checklist) and `/app/settings/security` (2FA,
  PIN, password, sessions, sign-in activity).
- `/admin`: enrol 2FA, then the console placeholder.
- Guards: `RequireAuth` (keeps `?next=`), `RequireVerified`, `GuestOnly`.
- The API client adds the CSRF header and refreshes on 401 (one refresh per tab, retried once).
- A readable `nine_s` hint cookie means visitors never call `/auth/me`.
- The header shows **Dashboard** when signed in.

### Seeds

- **All environments:** roles and permissions; the first Super Admin from `SUPERADMIN_*` env
  (only if none exists).
- **Dev only:** `customer@nine.test`, `admin@nine.test`, `support@nine.test`, password
  `Demo12345`. Refused in production.

## Tests

| Suite                                  | Result                                     |
| -------------------------------------- | ------------------------------------------ |
| shared unit (phone, schemas)           | 21 / 21                                    |
| api unit (crypto, production safety …) | 17 / 17                                    |
| web unit                               | 31 / 31                                    |
| api integration (MySQL 8.4)            | 50 / 50 (incl. new auth, security, limits) |
| Playwright e2e × 3 widths              | 115 passed, 5 skipped (viewport-specific)  |
| axe WCAG 2.1 AA on auth pages          | 0 serious/critical                         |
| `npm audit --omit=dev`                 | 0 vulnerabilities                          |

**Security tests include:**

- refresh-token reuse revokes the session;
- expired refresh tokens are rejected;
- tampered, foreign-signed and `alg=none` JWTs → 401;
- CSRF missing → 403; form-encoded posts → 415;
- lockout after 5 failures, even with the right password;
- identical errors for unknown accounts and wrong passwords;
- revoking another user's session → 404 (no IDOR);
- TOTP codes can't be replayed; recovery codes work once;
- staff can't skip or turn off 2FA;
- the PIN locks after 5 tries and resets via SMS;
- password reset is single-use and signs out everywhere;
- rate limits return 429;
- the dev outbox is absent in production and cookies are `Secure` there;
- the app won't boot in production without secrets.

**E2E journeys:**

- signup → verify email + phone → set PIN → sign out → sign in by phone;
- `?next=` redirect;
- lockout UI;
- forgot/reset password;
- TOTP enrolment, then sign-in with a recovery code;
- staff 2FA enrolment on first admin sign-in;
- a customer refused at the admin sign-in.

## Screenshots

`docs/screenshots/stage-03-auth/` holds 14 screens at 1440/768/390:

- login, login-error, login-2fa
- signup, verify, forgot-password, reset-password
- app-home, security, security-totp-setup, security-recovery-codes
- admin-login, admin-enrol-2fa, admin-console

Signed-in shots are produced by `scripts/shots-stage-03.mjs`. There are no mockups for auth
screens, so they follow the design system: dark surfaces, yellow pill buttons, Poppins/Inter
and the Caveat slogan.

## Notes and decisions

- **No Firebase.** Push is still planned as described in Stage 2 (in-app over SSE, APNs direct
  for iOS). `user_devices.push_token` is ready for it.
- A new account can sign in straight after signup but must verify email **and** phone before
  using `/app` or setting a PIN. Phone verification can be switched off in settings
  (`auth.requirePhoneVerification`), for example while an SMS provider isn't connected.
- `/app` and `/admin` are interim shells. The mockup-04 dashboard comes in Stage 6 and the
  mockup-08 admin in Stage 7, on the same routes.
- Production setup needs:
  - `SMTP_*`
  - `TERMII_API_KEY` and `TERMII_SENDER_ID` (a sender ID must be registered with Termii)
  - optionally `TURNSTILE_*`
  - `SUPERADMIN_*` for the first admin

# Fingerprint and face sign-in

## Website: passkeys

Customers add a passkey in **Settings › Security › Fingerprint and face sign-in**
(they confirm their password first). Next time, **Use fingerprint or face** on the
sign-in page opens the account with the device's fingerprint, face or screen lock.

- Works in recent Chrome, Edge, Safari and Firefox, on phones and computers
  (Windows Hello, Touch ID, Android fingerprint, iPhone Face ID).
- A passkey belongs to the domain in the address bar when it was added (the
  bare domain, so `www.` works too). The server uses whichever domain the site
  is opened on, so nothing needs changing for the move. Passkeys made on the
  test domain (safiyadanchadi.com.ng) don't carry over to thenineenergy.com:
  customers add them again there.
- A passkey counts as both sign-in steps, so customers with two-step sign-in
  skip the code. Staff still enter their authenticator code.
- Only the public key is stored (`passkeys` table). Adding or removing one is
  audit-logged, and the customer gets a "New passkey on your account" alert.

## App: fingerprint / Face ID lock

**Settings › Sign-in › Sign in with fingerprint** (shown when the phone has a
fingerprint or face set up). With it on, the app opens behind a lock screen,
and locks again after 2 minutes in the background. "Sign in with password
instead" signs out. Enrolling a new fingerprint or face turns the lock off, so
the customer signs in with their password once.

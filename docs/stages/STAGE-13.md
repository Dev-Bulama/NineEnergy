# Stage 13: Mobile app (Android and iPhone)

**Tag:** `v0.15.0` · **Branches:** `stage/13a`…`stage/13e-ci-release` · **App:** `apps/mobile`

A React Native app for Android and iPhone. It uses the same API and the same MySQL database as
the website: an account, wallet or purchase is the same in both. Firebase only delivers
Android push messages and stores nothing.

Screenshots of every screen: [`docs/screenshots/stage-13-mobile/`](../screenshots/stage-13-mobile/).

## What's in it

### 13a: Foundation

- Bare React Native 0.89 (JavaScript). It sits outside the npm workspaces, because it needs
  React 19 and the website uses 18; hPanel never installs it.
- **API client:** sends mobile, platform, version and device headers. Tokens are kept in the
  Keychain (iPhone) or Keystore (Android). One shared refresh covers parallel requests.
- **Sign-in screens:** welcome, sign in, two-step code with "remember this device", sign up,
  forgot password, verify email and phone. Forms use the website's own validation rules.
- **Version and maintenance gate:** the app checks the minimum version and maintenance mode
  set in Admin › Settings.
- **Tabs:** Home, Transactions, Support, Settings. Light and dark themes.

### 13b: Buying

- **Services:** from the catalogue the admin manages. Gas and oil show "coming soon" with the
  waitlist.
- **Buy screen:** provider tiles, saved numbers, amount chips, a plan picker with search,
  meter and smartcard checks, promo codes, a live quote and a fund-wallet prompt.
- **Paying:** 4-digit PIN pad, with optional fingerprint or Face ID. One idempotency key per
  attempt, so a retry never buys twice.
- **Receipt:** electricity token with copy, e-PINs, share, check status, buy again.

### 13c: Wallet and account

- **Wallet:** bank-transfer account, card, bank and USSD funding with the fee shown first. The
  server verifies a payment before crediting it.
- **Transactions:** status filter, search, endless scroll.
- **Notifications** and **support:** chat link and tickets, plus "Get help with this" on a
  receipt.
- **Settings:** profile, deletion request, password, signed-in devices, KYC tier 2, saved
  numbers, auto top-ups, refer and earn.

### 13d: Push, links, banners, offline

- **Push notifications:** through Firebase on Android and directly through Apple on iPhone.
  They follow each customer's notification settings. The token is removed on sign-out.
- **App links:** `thenineenergy.com/app/...` links open the right screen in the app.
- **Banners and pop-ups:** from Admin › Promotions, the same as on the website.
- **Offline:** an offline strip, cached screens, and buying turned off until the connection
  is back.

### 13e: Icons, splash screens, builds, store readiness

- **Logo:** rebuilt at high resolution from the original artwork (`scripts/brand/`). On dark
  backgrounds the emblem has a light contour that follows its outline.
- **Android:** launcher, round, adaptive and themed icons; a status-bar icon for push; a splash
  screen with the wordmark on Android 12+.
- **iPhone:** light, dark and tinted app icons, and a launch screen. Its layout is iPhone only,
  portrait.
- **Release signing:** Android signs with the Play upload key, which is never in git. Versions
  come from `package.json`.
- **Automatic builds** (`.github/workflows/mobile.yml`):
  - every app change builds Android and runs Maestro journeys on an Android 14 emulator
    against a test server (sign in, every tab, sign out);
  - an iOS simulator build runs for `main` and on request.
- **Store uploads** (`mobile-release.yml` with Fastlane):
  - Android goes to Play's internal testing track, iOS to TestFlight;
  - each platform waits until its secrets are added.
- **Docs:** [`apps/mobile/docs/releasing.md`](../../apps/mobile/docs/releasing.md) and
  [`store-listing.md`](../../apps/mobile/docs/store-listing.md) (a draft).
- **Fixes found by the new builds:**
  - the mobile tests failed on GitHub because the website's packages weren't installed in
    that job;
  - a Google sign-up test didn't expect phone verification to be on;
  - two part-1 mistakes that would have stopped `npm run android`: duplicate imports in
    `MainActivity.kt`, and notification settings that clashed with Firebase's;
  - release builds were still signed with the debug key.

## Tests

| Suite                  | Result                                                         |
| ---------------------- | -------------------------------------------------------------- |
| Mobile Jest + RNTL     | 33 passing (6 files)                                           |
| Release JS bundles     | Android and iOS build (`npm run bundle:check`)                 |
| API integration (push) | 8 new tests; 231 in total                                      |
| Maestro on emulator    | 3/3 journeys pass on Android 14 (CI, about 10 minutes per run) |
| iOS simulator build    | Not run yet: it needs a macOS runner (start it on request)     |

## Not done, and why

- **No build on a real phone from here.** This environment has no Android SDK or Mac. CI
  builds Android and runs it on an emulator; check it on your own phone with
  `npm run android`.
- **Store accounts.** Creating the Play Console and Apple Developer accounts, the upload key
  and the store listing needs you. `releasing.md` lists every step.
- **Store screenshots at Apple's exact sizes** will be captured when the listing is
  submitted.

## What you need to do

1. Pull and run the app on your phone (commands in `apps/mobile/README.md`). Check the new
   icon and splash screen.
2. When you're ready for the stores, follow `apps/mobile/docs/releasing.md`:
   - create the upload key;
   - create the Play Console app;
   - upload the first bundle by hand;
   - add the GitHub secrets, after which uploads are automatic.
3. Review `apps/mobile/docs/store-listing.md` and add a support email.

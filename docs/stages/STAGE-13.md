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
  - every app change builds Android (debug and release) and runs the Maestro journeys on
    Android 10 and Android 15 emulators against a test server (see Tests);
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

### 13f: Review for real phones

A review of everything that could stop the app working on a phone, then the whole app run on
Android 10 and Android 15 emulators. Problems found and fixed:

- **Keyboard on Android 15+.** The app draws edge to edge, and from Android 15 the system
  no longer shrinks the window for the keyboard, so it covered fields at the bottom of forms
  and sheets. Screens and sheets now make room for it.
- **First tap swallowed.** After typing (a phone number, say), the first tap on an amount or
  plan chip only closed the keyboard. A test now fails if any list or scroll view brings
  this back.
- **System navigation bar.** With three-button navigation, the last button of a screen,
  the tab labels and the payment page's own buttons sat under the bar.
- **Requests that never end.** A dead connection spun forever. Requests now time out after
  30 seconds; purchases after 60, longer than the server waits for VTpass. A retried
  payment can't charge twice (same idempotency key).
- **Unreadable secure storage** (after a restore or a Keystore reset) hung start-up. It now
  counts as signed out.
- **"Open on the website" links** went to `/app/...`, which the app claims as its own App
  Links, so they would bounce back into the app. They now go through `/login?next=`.
- **Payment page:** bank-app, USSD, phone and email links open on the phone.
- **A missing `.env.development` / `.env.production`** now falls back to the example file
  instead of a site that isn't live.
- **iOS:** the Face ID permission text was missing (iOS closes the app without it), and
  TestFlight's export question is answered.

### 13g: Logos

- **Partner logos:** Admin › Content › Partners. Each partner has a logo, a name, an
  optional link, show/hide and an order. The logos slide across the app's welcome screen,
  just above the buttons. The system splash screen itself can only show the app icon.
- **Service logos:** the VTpass import already copies each provider's logo. In Admin ›
  VTpass › Catalogue, open a service to upload a sharper one; it is used everywhere and kept
  across imports. "Use VTpass logo" goes back.
- **Landing-page photos:** the phones now show the brand emblem, with its contour, and the
  wordmark.

## Tests

| Suite                          | Result                                                                    |
| ------------------------------ | ------------------------------------------------------------------------- |
| Mobile Jest + RNTL             | 43 passing (8 files)                                                      |
| Release JS bundles             | Android and iOS build (`npm run bundle:check`)                            |
| API integration                | Partners and service logos added (4 tests); whole suite green on CI       |
| Playwright (web)               | Partners admin, service logo upload, phone and tablet layout; suite green |
| Maestro on Android 10 (API 29) | 10/10 journeys, no crashes or JavaScript errors in the phone log          |
| Maestro on Android 15 (API 35) | 10/10 journeys, no crashes; release APK builds for every phone CPU        |
| iOS simulator build            | Not run yet: it needs a macOS runner (start it on request)                |

The emulator journeys go through: sign in, set a PIN, fund the wallet through the card
page, buy airtime and electricity (token shown), every settings screen, light and dark
theme, data plan search, a support ticket, sign out, and the keyboard on forms and sheets.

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

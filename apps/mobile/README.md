# The Nine Energy — mobile app

React Native (bare CLI, no Expo) app for iOS and Android. Bundle ID `com.thenineenergy.app`.
It talks to the same API as the website (`/api/v1`), sending `X-Client: mobile` so sign-in
returns tokens in the response body instead of cookies.

This folder is **not** part of the npm workspaces: it uses React 19 (the website uses 18),
and the hPanel deploy must never install React Native. It has its own `package-lock.json`.
Shared code comes from `packages/shared` through Metro (`metro.config.js`).

## Setup

```bash
cd apps/mobile
npm install
cp .env.development.example .env.development   # API_URL for your machine
```

- Android: Android Studio (SDK Platform 37, Build-Tools 37, NDK 28.2) and JDK 17, then `npm run android`.
  Step by step for Windows: see "Run on Windows" below.
- iOS (macOS only): `bundle install && cd ios && bundle exec pod install && cd ..`, then `npm run ios`.

## Which server the app uses

Release builds are made for the live site (`API_URL` in `.env.production`, or
`https://thenineenergy.com` when that file doesn't exist; don't create one for store builds).
At launch, and each time the app comes back to the foreground, the app asks that site which
server to use: **Admin › Settings › Platform › Mobile app server**.

- Live server blank (the default): the apps stay on the live site.
- Test server + "Send the apps to the test server": every app moves to the test site, once
  it answers. Turn it off and they come back.

Switching signs app users out, because the two sites have different accounts. Settings shows
the server in use under the version number.

## Checks

| Command                | What it does                                                            |
| ---------------------- | ----------------------------------------------------------------------- |
| `npm test`             | Jest + React Native Testing Library (screens, API client, version gate) |
| `npm run lint`         | ESLint (the root config covers this folder)                             |
| `npm run bundle:check` | Builds the release JavaScript bundle for Android and iOS                |

From the repository root, `npm run test:mobile` runs the tests; the pre-commit hook runs them
when `apps/mobile/node_modules` exists.

## Where things are

| Path                        |                                                                                 |
| --------------------------- | ------------------------------------------------------------------------------- |
| `src/api/client.js`         | Fetch wrapper: mobile headers, Bearer token, one shared refresh, 426/503 events |
| `src/auth/storage.js`       | Tokens, device id and device-trust token in the Keychain / Keystore             |
| `src/auth/AuthProvider.js`  | Who is signed in                                                                |
| `src/AppGate.js`            | Minimum app version and maintenance screens                                     |
| `src/navigation/`           | Sign-in stack, verify step, and the four bottom tabs                            |
| `src/theme/`                | Dark and light palettes from the shared brand tokens                            |
| `src/components/icons.js`   | Every icon the app uses (one import each, to keep the bundle small)             |
| `src/screens/buy/`          | Services, the buy form, receipt and gas/oil waitlist                            |
| `src/screens/wallet/`       | Wallet, card funding (checkout page in a WebView) and the result screen         |
| `src/screens/support/`      | Chat (the admin's chat link in a WebView), tickets                              |
| `src/screens/settings/`     | Profile and account deletion, security, KYC, saved numbers, auto top-ups        |
| `src/lib/links.js`          | Website paths (notification links) to app screens                               |
| `src/lib/openLink.js`       | Opens a link from a push, a deep link or a banner; waits for sign-in if needed  |
| `src/push/`                 | Push permission, token registration, Android channels, opening tapped pushes    |
| `src/components/Banners.js` | Banners from Admin › Content: notice bar, marquee, home slider, inline, pop-up  |
| `preview/`                  | Browser preview of the real screens, for screenshots (`npm run screenshots`)    |

Card payments: the app opens the payment provider's checkout page. When it returns to the
website's `/app/wallet/callback`, the app stops it and asks the API to verify the payment. The
wallet is only credited by the server. Uploading KYC tier 3 documents, two-step verification
setup and creating auto top-ups stay on the website for now.

## Build settings

`react-native-config` reads `.env.development` (debug) and `.env.production` (release). None of
the values are secret; they are compiled into the app. See `.env.example`.
Never commit `.env.*`, `google-services.json`, `GoogleService-Info.plist` or keystores.

## Releasing, icons and splash screens

- [docs/releasing.md](docs/releasing.md): Android upload key and Play Console (Windows), iOS on a
  Mac, versions, and where every icon and splash image lives.
- [docs/store-listing.md](docs/store-listing.md): store text and data-safety answers (a draft).
- Icons and splash screens are generated from the logo by `scripts/brand/` (Python + Pillow).

## Push notifications

The server sends pushes; the app only registers this phone. There is no Firebase database:
Firebase only carries Android pushes (iPhones get them straight from Apple). Pushes follow
each customer's notification settings and stop when they sign out.

1. In the [Firebase console](https://console.firebase.google.com) create a project and add an
   Android app with package name `com.thenineenergy.app`.
2. Download `google-services.json` and put it at `apps/mobile/android/app/google-services.json`
   (git ignores it). Without it the app still builds; it just gets no pushes.
3. Firebase › Project settings › Service accounts › **Generate new private key**. Paste the whole
   file into the website's Admin › Integrations › **Android push (Firebase)**, turn it on and
   press **Test**.
4. iPhone (later, on a Mac): add `GoogleService-Info.plist` to the Xcode project, and an APNs key
   in Admin › Integrations › Apple push.

Android channels (users can mute each in the phone's settings): Purchases and wallet, Security
alerts, Offers and news.

## Links that open the app

`thenineenergy://app/...` and `https://thenineenergy.com/app/...` open the matching screen
(for example `/app/wallet`, `/app/transactions/NE-123`, `/app/buy/data?service=mtn-data`).
If nobody is signed in, the screen opens right after sign-in. For the https links to open the
app without asking, set on the server: `ANDROID_CERT_SHA256` (the release signing key's
SHA-256 fingerprint, from Play Console › App integrity) and `IOS_TEAM_ID`. The site then serves
`/.well-known/assetlinks.json` and `/.well-known/apple-app-site-association`.

To try a link on a running Android emulator or phone (Command Prompt):

```bat
adb shell am start -a android.intent.action.VIEW -d "thenineenergy://app/wallet"
```

## Run on Windows (Command Prompt)

One-time installs:

1. **Node.js 22 LTS** from nodejs.org.
2. **JDK 17**: `winget install Microsoft.OpenJDK.17` (or Azul Zulu 17).
3. **Android Studio**. In _More Actions → SDK Manager_, install _Android SDK Platform 37_,
   _Android SDK Build-Tools 37_, _NDK (Side by side) 28.2.13676358_ and _Android SDK
   Command-line Tools_. In _Device Manager_, create a phone emulator (or plug in an Android
   phone with USB debugging on).
4. Tell Windows where the SDK is, then **close and reopen** Command Prompt:

```bat
setx ANDROID_HOME "%LOCALAPPDATA%\Android\Sdk"
```

Keep the project in a short folder such as `C:\dev\NineEnergy`: Windows' path-length limit
breaks Android builds in deep folders.

Each time:

```bat
cd C:\dev\NineEnergy
git pull
cd apps\mobile
npm install
if not exist .env.development copy .env.development.example .env.development
npm start
```

Leave that window open (it is Metro, which serves the app's code). In a **second** Command
Prompt, with the emulator running or the phone plugged in:

```bat
cd C:\dev\NineEnergy\apps\mobile
npm run android
```

The first build downloads Gradle and takes 5–15 minutes; later ones take about a minute.
`npm run android` builds only for the connected phone or emulator (`--active-arch-only`);
release builds still include every architecture.
Debug builds talk to the test server set in `.env.development`.

Problems:

- `"%ANDROID_HOME%\platform-tools\adb" devices` should list your emulator or phone; if not,
  start the emulator first.
- After changing `.env.development` or adding a package, stop both windows and run
  `cd android && gradlew clean && cd ..`, then `npm start -- --reset-cache` and `npm run android`.
- "Unable to connect to the child process 'Gradle Worker Daemon'" or a build that runs for
  hours: the PC ran out of memory. Close Android Studio, browsers and other heavy apps, run
  `cd android && gradlew --stop && cd ..`, then `npm run android` again. On a PC with 8 GB of
  RAM, also add `org.gradle.workers.max=2` to `%USERPROFILE%\.gradle\gradle.properties`.

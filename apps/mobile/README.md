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

## Checks

| Command                | What it does                                                            |
| ---------------------- | ----------------------------------------------------------------------- |
| `npm test`             | Jest + React Native Testing Library (screens, API client, version gate) |
| `npm run lint`         | ESLint (the root config covers this folder)                             |
| `npm run bundle:check` | Builds the release JavaScript bundle for Android and iOS                |

From the repository root, `npm run test:mobile` runs the tests; the pre-commit hook runs them
when `apps/mobile/node_modules` exists.

## Where things are

| Path                       |                                                                                 |
| -------------------------- | ------------------------------------------------------------------------------- |
| `src/api/client.js`        | Fetch wrapper: mobile headers, Bearer token, one shared refresh, 426/503 events |
| `src/auth/storage.js`      | Tokens, device id and device-trust token in the Keychain / Keystore             |
| `src/auth/AuthProvider.js` | Who is signed in                                                                |
| `src/AppGate.js`           | Minimum app version and maintenance screens                                     |
| `src/navigation/`          | Sign-in stack, verify step, and the four bottom tabs                            |
| `src/theme/`               | Dark and light palettes from the shared brand tokens                            |
| `src/components/icons.js`  | Every icon the app uses (one import each, to keep the bundle small)             |
| `src/screens/buy/`         | Services, the buy form, receipt and gas/oil waitlist                            |
| `src/screens/wallet/`      | Wallet, card funding (checkout page in a WebView) and the result screen         |
| `src/screens/support/`     | Chat (the admin's chat link in a WebView), tickets                              |
| `src/screens/settings/`    | Profile and account deletion, security, KYC, saved numbers, auto top-ups        |
| `src/lib/links.js`         | Website paths (notification links) to app screens                               |

Card payments: the app opens the payment provider's checkout page. When it returns to the
website's `/app/wallet/callback`, the app stops it and asks the API to verify the payment. The
wallet is only credited by the server. Uploading KYC tier 3 documents, two-step verification
setup and creating auto top-ups stay on the website for now.

## Build settings

`react-native-config` reads `.env.development` (debug) and `.env.production` (release). None of
the values are secret; they are compiled into the app. See `.env.example`.
Never commit `.env.*`, `google-services.json`, `GoogleService-Info.plist` or keystores.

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
Debug builds talk to the test server set in `.env.development`.

Problems:

- `"%ANDROID_HOME%\platform-tools\adb" devices` should list your emulator or phone; if not,
  start the emulator first.
- After changing `.env.development` or adding a package, stop both windows and run
  `cd android && gradlew clean && cd ..`, then `npm start -- --reset-cache` and `npm run android`.

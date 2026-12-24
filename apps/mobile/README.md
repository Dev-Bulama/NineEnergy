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

- Android: Android Studio with SDK 36 and an emulator, then `npm run android`.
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

## Build settings

`react-native-config` reads `.env.development` (debug) and `.env.production` (release). None of
the values are secret; they are compiled into the app. See `.env.example`.
Never commit `.env.*`, `google-services.json`, `GoogleService-Info.plist` or keystores.

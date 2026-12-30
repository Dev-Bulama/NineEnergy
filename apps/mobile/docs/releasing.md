# Releasing the apps

One codebase, two apps: **Android** (Google Play) and **iOS** (App Store). Both use the
same API and database as the website. App ID on both: `com.thenineenergy.app`.

## Icons and splash screens

All generated from the logo by two scripts. Re-run them only if the logo changes:

```bash
python3 apps/mobile/scripts/brand/superres.py     # rebuilds design/brand/emblem-hd.png, wordmark-hd.png
python3 apps/mobile/scripts/brand/make_assets.py  # every icon, splash image and store graphic
```

| What                             | Where                                                                       |
| -------------------------------- | --------------------------------------------------------------------------- |
| Android launcher icon (all)      | `android/app/src/main/res/mipmap-*` + `mipmap-anydpi-v26/ic_launcher*.xml`  |
| Android 13 themed icon           | `mipmap-*/ic_launcher_monochrome.png`                                       |
| Push notification icon (Android) | `android/app/src/main/res/drawable-*/ic_notification.png`                   |
| Android splash                   | `drawable-*/splash_icon.png`, `splash_branding.png`, `values*/styles.xml`   |
| iOS app icon (light/dark/tinted) | `ios/NineEnergy/Images.xcassets/AppIcon.appiconset`                         |
| iOS launch screen                | `ios/NineEnergy/LaunchScreen.storyboard` + `SplashEmblem`, `SplashWordmark` |
| Play Store icon, feature graphic | `fastlane/metadata/android/en-US/images/`                                   |
| App's own logo                   | `src/assets/emblem.png` (@2x, @3x)                                          |

On the dark background the emblem gets a light contour following its outline, so its black
stripe never disappears. Previews: `docs/screenshots/stage-13-mobile/60-62-*.png`.

## Versions

Set the version once in `apps/mobile/package.json` (`"version": "1.0.0"`).

- **Android:** the version name comes from `package.json`. The version code is derived from it
  (1.2.3 becomes 10203), or comes from the `VERSION_CODE` environment variable in CI.
- **iOS:** the release lane copies the version from `package.json` and sets a new build number
  for each upload. When building by hand in Xcode, set the same version (General › Version).

## Android (on Windows)

### 0. Let Windows build long file paths (once per PC)

Without this the build stops with `ninja: error: ... Filename longer than 260 characters`.
One of the native files has a path over 260 characters wherever the project lives, so moving
the folder doesn't help. Windows must allow long paths, and the `ninja` program that Android
Studio's CMake 3.22.1 uses must be a version that understands them (1.12 or later).

In a Command Prompt opened **as administrator**:

```bat
reg add HKLM\SYSTEM\CurrentControlSet\Control\FileSystem /v LongPathsEnabled /t REG_DWORD /d 1 /f
```

Then, in a normal Command Prompt, replace ninja (the old one is kept as `ninja-old.exe`):

```bat
cd %LOCALAPPDATA%\Android\Sdk\cmake\3.22.1\bin
ren ninja.exe ninja-old.exe
curl -L -o ninja.zip https://github.com/ninja-build/ninja/releases/download/v1.12.1/ninja-win.zip
tar -xf ninja.zip
del ninja.zip
ninja --version
```

Restart the PC, then delete the old native build folders before building again:

```bat
cd C:\dev\NineEnergy\apps\mobile\android
rmdir /s /q app\.cxx app\build
```

### 1. Create the upload key (once)

Keep the file and passwords safe and **out of git**. Losing them means asking Google to reset
the key.

```bat
cd %USERPROFILE%
keytool -genkeypair -v -storetype PKCS12 -keystore nine-upload.keystore -alias nine-upload -keyalg RSA -keysize 2048 -validity 10000
```

`keytool` comes with Android Studio's Java. If Windows can't find it, use
`"C:\Program Files\Android\Android Studio\jbr\bin\keytool"`.

Then add these four lines to `%USERPROFILE%\.gradle\gradle.properties` (create the file if
it doesn't exist):

```
NINE_UPLOAD_STORE_FILE=C:/Users/YOUR_NAME/nine-upload.keystore
NINE_UPLOAD_STORE_PASSWORD=the password you chose
NINE_UPLOAD_KEY_ALIAS=nine-upload
NINE_UPLOAD_KEY_PASSWORD=the password you chose
```

### 2. Build the release bundle

```bat
cd C:\dev\NineEnergy\apps\mobile\android
gradlew bundleRelease
```

The file to upload: `android\app\build\outputs\bundle\release\app-release.aab`.

To try the release build on a phone first: `gradlew installRelease`.

### 3. Google Play Console

1. Create the app ("The Nine Energy"). Choose the default language English (United Kingdom)
   or (United States), and the free app type.
2. Turn on **Play App Signing** (the default) and upload `app-release.aab` to **Internal
   testing** first.
3. Fill in the store listing from `apps/mobile/docs/store-listing.md`. Use the icon and feature graphic in
   `fastlane/metadata/android/en-US/images/`.
4. App integrity › App signing: copy the **SHA-256 certificate fingerprint**. On the server set
   `ANDROID_CERT_SHA256=` to it, so `https://thenineenergy.com/app/...` links open the app.

## iOS (needs a Mac with Xcode)

Apple only builds iPhone apps on a Mac. Options: your own Mac, a borrowed one, or a cloud Mac
(GitHub Actions macOS runners, Codemagic, or MacinCloud).

1. Join the Apple Developer Program (organisation account: needs a D-U-N-S number).
2. On the Mac:

   ```bash
   cd apps/mobile && npm install && cd ios && pod install && open NineEnergy.xcworkspace
   ```

   iOS reads its build settings from `apps/mobile/.env`: copy `.env.development` (testing) or
   `.env.production` (store builds) to `.env` first. Fastlane and CI pick the production file
   themselves.

3. In Xcode, open NineEnergy › Signing & Capabilities:
   - choose your Team;
   - keep **Push Notifications** and **Associated Domains** (they are already in the
     entitlements file).
4. Add `GoogleService-Info.plist` (from Firebase) to the NineEnergy folder in Xcode. Add an APNs
   key in the website's Admin › Integrations › Apple push.
5. Product › Archive, then Distribute App › App Store Connect. Test it in TestFlight before
   submitting.
6. On the server set `IOS_TEAM_ID=` (your 10-character team ID) for Universal Links.

The app is **iPhone only** (no iPad layout). The screenshots and the App Store checklist are in
`apps/mobile/store/` (`app-store/` and `APP-STORE-SETUP.md`).

## Automatic builds and store uploads (GitHub Actions)

Two workflows in `.github/workflows/`:

**Mobile builds** (`mobile.yml`) runs whenever the app changes.

- **Android:** builds the app, starts the API with demo data and mock VTpass and Paystack, and
  runs the Maestro journeys in `apps/mobile/.maestro/` on an Android 14 emulator: sign in, every
  tab, sign out. Screenshots, logs and the APK are kept as a download on the run's page.
- **iOS:** builds for the simulator. It runs only for `main` and on request (Actions › Mobile
  builds › Run workflow), because macOS minutes cost ten times as much.

**Mobile release** (`mobile-release.yml`) uploads store builds. Start it from Actions › Mobile
release › Run workflow, or push a tag such as `mobile-v1.0.0`.

- Android goes to Play's **internal testing** track.
- iOS goes to **TestFlight**.
- Each platform is skipped, with a note on the run, until its secrets exist. Add them in GitHub:
  the repository's Settings › Secrets and variables › Actions.

| Name                             | Kind     | What it is                                                                                                                            |
| -------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `ANDROID_UPLOAD_KEYSTORE_BASE64` | secret   | The upload key file, base64: `certutil -encode nine-upload.keystore key.txt`, then paste the lines between the BEGIN and END lines    |
| `NINE_UPLOAD_STORE_PASSWORD`     | secret   | Its store password                                                                                                                    |
| `NINE_UPLOAD_KEY_ALIAS`          | secret   | `nine-upload`                                                                                                                         |
| `NINE_UPLOAD_KEY_PASSWORD`       | secret   | Its key password                                                                                                                      |
| `PLAY_JSON_KEY`                  | secret   | A Google Cloud service account key (JSON) invited in Play Console › Users and permissions with release rights                         |
| `GOOGLE_SERVICES_JSON`           | secret   | Optional: `google-services.json` from Firebase (Android push)                                                                         |
| `ASC_KEY_ID`, `ASC_ISSUER_ID`    | secret   | App Store Connect › Users and Access › Integrations › App Store Connect API (access: Admin, so it can create the signing certificate) |
| `ASC_KEY_P8`                     | secret   | The contents of that `.p8` file                                                                                                       |
| `GOOGLE_SERVICE_INFO_PLIST`      | secret   | Optional: `GoogleService-Info.plist` from Firebase                                                                                    |
| `IOS_TEAM_ID`                    | variable | Your 10-character Apple team ID                                                                                                       |
| `PLAY_RELEASE_STATUS`            | variable | Optional: `completed` once the app has passed its first Play review (default `draft`)                                                 |
| `MOBILE_API_URL`                 | variable | Optional: the website the store builds talk to (default `https://thenineenergy.com`)                                                  |
| `IOS_STORE_URL`                  | variable | Optional: the App Store link, for the "Update now" screen on iPhones                                                                  |

Step-by-step for all of these, written for Windows: `apps/mobile/store/GITHUB-RELEASES.md`.

Before the first automatic Android upload:

- the app must exist in the Play Console;
- one bundle must have been uploaded by hand (step 3 above).

Google requires that. Build numbers from CI start at 100000, so they always come after builds
made by hand.

The same lanes run on a computer too, from `apps/mobile` with Ruby installed:
`bundle install`, then `bundle exec fastlane android build`. The lanes are in
`fastlane/Fastfile`.

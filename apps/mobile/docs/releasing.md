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
- **iOS:** set the same version in Xcode (General › Version), and raise the Build number for
  each upload.

## Android (on Windows)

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

3. In Xcode, open NineEnergy › Signing & Capabilities:
   - choose your Team;
   - keep **Push Notifications** and **Associated Domains** (they are already in the
     entitlements file).
4. Add `GoogleService-Info.plist` (from Firebase) to the NineEnergy folder in Xcode. Add an APNs
   key in the website's Admin › Integrations › Apple push.
5. Product › Archive, then Distribute App › App Store Connect. Test it in TestFlight before
   submitting.
6. On the server set `IOS_TEAM_ID=` (your 10-character team ID) for Universal Links.

The app is **iPhone only** (no iPad layout). In App Store Connect, upload 6.7" and 6.5" iPhone
screenshots.

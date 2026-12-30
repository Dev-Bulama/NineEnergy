# Store kits: Google Play and the App Store

Everything to upload to both stores, in one folder.

**Start here:**

- `PLAY-STORE-SETUP.md`: Google Play, step by step.
- `APP-STORE-SETUP.md`: the App Store, step by step.
- `GITHUB-RELEASES.md`: set up GitHub once, then send builds to either store with one click.

## Google Play Rebuild it with

`apps/mobile/scripts/store/make_store_kit.mjs` (instructions at the top of that file).

| Folder / file                                       | What it is                                      | Where it goes in Play Console                           |
| --------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------- |
| `play-store/listing/app-icon-512.png`               | App icon, 512 × 512                             | Main store listing › App icon                           |
| `play-store/listing/feature-graphic-1024x500.png`   | Feature graphic, 1024 × 500                     | Main store listing › Feature graphic                    |
| `play-store/screenshots/01…08-*.png`                | Phone screenshots, 1080 × 1920, with headlines  | Main store listing › Phone screenshots (upload all 8)   |
| `play-store/tablet-7in/`, `play-store/tablet-10in/` | Tablet screenshots, 1200 × 1920 and 1600 × 2560 | 7-inch and 10-inch tablet screenshots (optional)        |
| `play-store/splash/splash-*.png`                    | The splash screen as pictures (3 phone sizes)   | Not uploaded: for reviews, social posts and the website |
| `../docs/store-listing.md`                          | App name, descriptions, data-safety answers     | Main store listing, Data safety                         |
| `PLAY-STORE-SETUP.md`                               | Step-by-step Play Console checklist             |                                                         |

## App Store (iPhone)

| Folder / file                         | What it is                                        | Where it goes in App Store Connect                |
| ------------------------------------- | ------------------------------------------------- | ------------------------------------------------- |
| `app-store/iphone-6.9in/01…08`        | iPhone screenshots, 1320 × 2868                   | Version page › iPhone 6.9" Display (upload all 8) |
| `app-store/iphone-6.5in/01…08`        | iPhone screenshots, 1284 × 2778                   | iPhone 6.5" Display, only if it's asked for       |
| `app-store/listing/app-icon-1024.png` | App icon, 1024 × 1024, no transparency            | Built into the app; keep for marketing            |
| `APP-STORE-SETUP.md`                  | Step-by-step App Store checklist and listing text |                                                   |

## The splash screen

The real splash screen is built into the app (`android/app/src/main/res`). It follows
Google's Android 12+ rules, so it looks the same on every phone from Android 7 to 16:

- the brand's black background (`#050505`), so there's no white flash;
- the emblem centred inside the 288dp icon area (the inner two thirds, so no edge is cut off);
- "The Nine Energy" wordmark at the bottom (Android 12+), the "branding image" Google allows;
- no extra splash activity, no waiting timer and no adverts, as Google's policy asks.

The images in `play-store/splash/` show exactly what a phone draws.

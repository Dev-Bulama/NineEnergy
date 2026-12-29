# Putting The Nine Energy on Google Play: checklist

Work through these in order. Items marked **(you)** need your accounts, documents or decisions.
Everything else is already done in the app and website.

## Already done in the app

- [x] App ID `com.thenineenergy.app`, app name "The Nine Energy", version 1.0.0 (version code 10000).
- [x] Targets Android 17 (API 37). Google asks new apps to target API 36 or later, so this is fine.
- [x] Minimum Android 7 (API 24).
- [x] Builds as an Android App Bundle (`.aab`), which Google requires.
- [x] Supports 16 KB memory pages (React Native 0.89), which apps targeting Android 15+ need.
- [x] Adaptive launcher icon, Android 13 themed icon, push-notification icon.
- [x] A splash screen built to Google's rules (see `README.md` in this folder).
- [x] Only two permissions: internet and notifications. Android asks before showing
      notifications, and fingerprint is used through the system prompt.
- [x] No adverts, no tracking or analytics SDKs. Firebase is used only to deliver push
      notifications.
- [x] Account deletion in the app (Settings › Profile) **and** on a public web page:
      https://thenineenergy.com/delete-account. Google requires both.
- [x] Privacy policy at https://thenineenergy.com/privacy.
- [x] Store graphics and screenshots in `play-store/`, listing text in `../docs/store-listing.md`.

## 1. Google Play developer account (you)

- Sign up at https://play.google.com/console with a company Google account (for example
  apps@thenineenergy.com), not a personal Gmail.
- **Choose "Organization", not "Personal".** Google asks apps that handle money (wallets and
  payments) to be published by an organisation. An organisation account also skips the rule
  that new personal accounts must run a 14-day closed test with 12 testers first.
- You need: the company's CAC registration details, a **D-U-N-S number** (see below), a
  company website on the same domain as the email, a phone number and the one-off US$25 fee.
- Google verifies the organisation. This can take a few days.

### The D-U-N-S number

A D-U-N-S number is a free nine-digit ID that Dun & Bradstreet (D&B), a business-records
company, gives to registered businesses. Google uses it to check that your organisation is
real. Apple asks for the same number if you later publish the iPhone app.

1. **Check first:** your company may already have one. Search at
   https://www.dnb.com/duns-number/lookup.html (Google's sign-up form also has a lookup).
2. **If not, request one free** from D&B's request form (linked from that page, or from
   Google's sign-up). Choose Nigeria as the country.
3. **What they ask for:** the company's legal name **exactly as on your CAC certificate**, its
   registered address, phone number, CAC (RC) number, type of business and number of staff,
   and a contact person with a company email.
4. **What happens next:** D&B may call or email to confirm the details. The number usually
   arrives in 5 to 14 working days; it can take up to 30. It's free; ignore offers to pay
   for a faster service unless you're in a hurry.
5. **Before you use it:** the name and address on Google's form must match D&B's record
   letter for letter. If you change address later, update D&B too.

## 2. Upload key (you, once, on your PC)

The APK you've been testing is signed with the **debug key** unless you've set up an upload
key. Google Play doesn't accept debug-signed bundles.

1. Follow "1. Create the upload key" in `apps/mobile/docs/releasing.md`.
2. Back up `nine-upload.keystore` and both passwords somewhere safe (a password manager and
   an offline copy). **Never put the keystore or passwords in git, email or chat.**
3. Build the bundle:

```bat
cd C:\dev\NineEnergy\apps\mobile\android
gradlew clean bundleRelease
```

The file to upload: `C:\dev\NineEnergy\apps\mobile\android\app\build\outputs\bundle\release\app-release.aab`.

## 3. Create the app in Play Console

1. **Create app:** name "The Nine Energy", default language English, type **App**, **Free**.
   Accept the declarations.
2. **App signing:** keep **Play App Signing** on (the default). Google keeps the real signing
   key; your upload key only proves an upload came from you.

## 4. "Set up your app" tasks (Dashboard)

| Task                        | What to enter                                                                                                                                                                                                                                                                                                                                                                           |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Privacy policy              | `https://thenineenergy.com/privacy`                                                                                                                                                                                                                                                                                                                                                     |
| App access                  | "All or some functionality is restricted". Give a **reviewer account** (email and password) that can sign in without a code. See below.                                                                                                                                                                                                                                                 |
| Ads                         | No, the app doesn't contain ads.                                                                                                                                                                                                                                                                                                                                                        |
| Content rating              | Fill in the questionnaire. Category: "All other app types". Answer No to violence, sexuality, gambling etc. Expected: rated for everyone (3+/PEGI 3).                                                                                                                                                                                                                                   |
| Target audience and content | **18 and over** only. Not designed for children.                                                                                                                                                                                                                                                                                                                                        |
| News app                    | No. ("What's new" is company news, not a news publication.)                                                                                                                                                                                                                                                                                                                             |
| Data safety                 | Use the table in `../docs/store-listing.md` (see notes below).                                                                                                                                                                                                                                                                                                                          |
| Government app              | No.                                                                                                                                                                                                                                                                                                                                                                                     |
| Financial features          | Tick what the app does: **bill payments and top-ups**, and a **wallet funded by card or bank transfer** (through Paystack). It doesn't offer loans, investment, crypto or bank accounts. Google may ask for proof that a licensed payment partner handles the money; Paystack's licence covers the payment processing. **Check this with your lawyer or accountant before you answer.** |
| Health apps                 | No.                                                                                                                                                                                                                                                                                                                                                                                     |
| Account deletion            | Users can delete their account: yes. URL: `https://thenineenergy.com/delete-account`.                                                                                                                                                                                                                                                                                                   |

### The reviewer account

Google's reviewers must be able to sign in. Before you submit:

1. Create a normal customer account on the live site (for example
   `playreview@thenineenergy.com`) and confirm it.
2. Don't turn on two-step sign-in for it, so no code is needed.
3. Optional: give it a small wallet balance (for example ₦500) with a wallet adjustment, so a
   reviewer can try a ₦50 airtime purchase.
4. Put the email and password in **App access**. Keep the account until the review is done.

### Data safety notes

- Data collected: name, email, phone (account); purchase history (app functionality);
  device ID and push token (security, notifications). Profile photos are optional and
  set on the website.
- Data is encrypted in transit: Yes.
- Users can ask for their data to be deleted: Yes (the URL above).
- Card details: not collected by the app (Paystack's secure page handles them).
- Data shared with third parties: purchase details go to the service providers (VTpass,
  electricity companies) only to deliver what the customer bought. This counts as "service
  provider" use, which Google doesn't treat as sharing.

## 5. Store listing (Grow › Store presence › Main store listing)

| Field             | Where it is                                                          |
| ----------------- | -------------------------------------------------------------------- |
| App name          | The Nine Energy                                                      |
| Short description | `../docs/store-listing.md` (80 characters)                           |
| Full description  | `../docs/store-listing.md`                                           |
| App icon          | `play-store/listing/app-icon-512.png`                                |
| Feature graphic   | `play-store/listing/feature-graphic-1024x500.png`                    |
| Phone screenshots | All 8 in `play-store/screenshots/`, in order                         |
| 7-inch tablet     | All 8 in `play-store/tablet-7in/` (optional but recommended)         |
| 10-inch tablet    | All 8 in `play-store/tablet-10in/` (optional but recommended)        |
| Category          | Finance (tags: bill payment, mobile top-up)                          |
| Contact details   | Support email, website `https://thenineenergy.com`, phone (optional) |

**Screenshot sizes:** Google needs one phone set; it shows the same set on every phone size,
so there's nothing to make per phone. Tablet and Chromebook sets are optional: without tablet
screenshots the app still installs on tablets, but isn't featured in tablet sections. The
tablet sets here cover that. Each picture must be a PNG or JPEG of 320 to 3,840 pixels a side,
no more than twice as long as it is wide; all of these are.

## 6. Test, then release

1. **Internal testing** (Testing › Internal testing): create a release, upload the `.aab`,
   add up to 100 testers' emails and share the opt-in link. Installs come from Play within
   minutes. Check sign-in, a real ₦50 purchase, push notifications, fingerprint and links.
2. **Production:** Production › Create release › add the same bundle from the library ›
   countries: **Nigeria** (add more later) › Review › **Start rollout**. The first review
   usually takes 3 to 7 days. Google emails you with the result.
3. After Google's first approval, copy the **SHA-256 certificate fingerprint** from
   Test and release › Setup › App signing. In hPanel, set `ANDROID_CERT_SHA256=` to it in the
   API's environment and redeploy, so `thenineenergy.com/app/...` links open the app.

## 7. Later updates

Updating is easy. Customers get the new version automatically through Play (or tap Update),
and keep their sign-in and settings.

1. Make the change and raise the version (below).
2. Build a new `.aab` and upload it as a new release: Internal testing first, then promote it
   to Production with one button (Promote release).
3. Google reviews updates too, usually within hours to a day or two.

**One click, no PC build:** the repo already has a **Mobile release** workflow on GitHub. Once
its secrets are added (the upload key, its passwords and a Play service-account key: the
table in `apps/mobile/docs/releasing.md`), go to GitHub › Actions › Mobile release › **Run
workflow**. It builds the signed bundle in the cloud and uploads it to Play's internal
testing track. You then press Promote to Production in Play Console. Paid services like
Codemagic or Bitrise do the same, but you don't need them.

If the app ever needs everyone on the newest version (for example after a security fix),
raise **Admin › Settings › General › Platform › Minimum mobile app version**: older apps
then show "Update now".

Every new upload needs a higher version code than the last one. Raise the version in
`apps/mobile/package.json` (1.0.1 becomes version code 10001), or for a quick rebuild of
the same version, set it for one build:

```bat
set VERSION_CODE=10001
```

```bat
gradlew bundleRelease
```

## Before you submit: last checks (you)

- [ ] The app points at the live API, not the test domain safiyadanchadi.com.ng. On your PC,
      if `C:\dev\NineEnergy\apps\mobile\.env.production` exists it must say
      `API_URL=https://thenineenergy.com` (without that file the build already uses it).
      thenineenergy.com must be live before you submit.
- [ ] Paystack and VTpass keys on the server are **live** keys.
- [x] Terms of Service, Refund Policy and Privacy Policy are final (no draft notices). Fill in
      anything your adviser wants added in Admin › Content › Pages.
- [ ] Support email in the listing works and someone reads it.
- [ ] The reviewer account signs in on a phone with the release build.

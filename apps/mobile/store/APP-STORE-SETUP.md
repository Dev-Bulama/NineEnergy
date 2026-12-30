# Putting The Nine Energy on the App Store: checklist

The iPhone version of the same app. Everything a customer sees and does is the same as on
Android: same account, same wallet, same database.

To upload builds from GitHub (no Mac needed), follow `GITHUB-RELEASES.md` once this
checklist's account steps are done.

## Already done in the app

- [x] iPhone only (no iPad layout), iOS 15.1 and newer.
- [x] App icon 1024 × 1024 with no transparency: `app-store/listing/app-icon-1024.png`, also
      built into the app.
- [x] Launch screen: the brand's black background and emblem, no white flash.
- [x] Face ID permission text: "Use Face ID to open the app and to confirm payments instead of
      typing your PIN."
- [x] Account deletion inside the app (Settings › Profile), which Apple requires, plus the
      public page `https://thenineenergy.com/delete-account`.
- [x] No Google or Facebook sign-in in the app, so Apple doesn't require "Sign in with Apple".
- [x] Encryption question answered in the app (`ITSAppUsesNonExemptEncryption = NO`: only
      standard HTTPS), so no export paperwork for each upload.
- [x] Privacy manifest (`PrivacyInfo.xcprivacy`): no tracking, and the system APIs it uses are
      declared. It is now packed into the app.
- [x] Push notifications and Universal Links set up in the project.
- [x] Screenshots for both iPhone sizes Apple asks for (below).

## 1. Apple Developer Program (you)

Apple asks financial apps to be published by a **company**, not a person (guideline
5.1.1(ix)). So enrol as an **organisation**.

1. Create an Apple Account for the business (for example `apps@thenineenergy.com`). Turn on
   two-factor authentication.
2. Go to `developer.apple.com/programs/enroll` › Start your enrollment › **Organization**.
3. You need:
   - the company's legal name exactly as registered with the CAC;
   - the **D-U-N-S number**, the same one you got for Google Play;
   - a website on the company's domain (`thenineenergy.com`);
   - a work email on that domain.
4. Apple phones to verify you're allowed to sign for the company. Then pay **US$99 a year**.
5. Approval usually takes a few days, sometimes up to two weeks.

## 2. Register the app's ID (developer.apple.com › Certificates, IDs & Profiles)

1. **Identifiers › +** › App IDs › App.
   - Description: `The Nine Energy`
   - Bundle ID: **Explicit**, `com.thenineenergy.app`. It must match exactly.
   - Capabilities: tick **Push Notifications** and **Associated Domains**.
2. **Keys › +** › name it "Nine push", tick **Apple Push Notifications service (APNs)** ›
   Register › **Download** the `.p8` file. Apple lets you download it only once, so keep it safe.
   Note its **Key ID**.
3. Find your **Team ID**: Membership details, 10 characters (for example `A1B2C3D4E5`).

## 3. Push notifications (you)

The server sends iPhone notifications straight to Apple.

1. On the website: **Admin › Integrations › Apple push**. Enter:
   - the push key's Key ID;
   - your Team ID;
   - bundle ID `com.thenineenergy.app`;
   - the contents of the `.p8` file.

   The key is stored encrypted and never shown again in full.

2. In Firebase (the project you already use for Android): **Project settings › Add app ›
   iOS**, bundle ID `com.thenineenergy.app`. Download **`GoogleService-Info.plist`**. It
   becomes a GitHub secret in `GITHUB-RELEASES.md`. Don't put it in git.
3. In the same project: **Project settings › Cloud Messaging › Apple app configuration** ›
   upload the same `.p8` key with its Key ID and Team ID.
4. On the server's `.env` (hPanel), set `IOS_TEAM_ID=` to your Team ID. This turns on
   Universal Links, so links to thenineenergy.com open the app.

## 4. Create the app in App Store Connect (appstoreconnect.apple.com)

**Apps › + › New App:**

| Field            | Value                                         |
| ---------------- | --------------------------------------------- |
| Platform         | iOS                                           |
| Name             | The Nine Energy                               |
| Primary language | English (U.K.). Nigeria uses UK spelling.     |
| Bundle ID        | `com.thenineenergy.app` (from step 2)         |
| SKU              | `nine-energy-ios` (any text, only you see it) |
| User access      | Full access                                   |

## 5. App information and pricing

- **Category:** Finance. Secondary: Utilities.
- **Content rights:** No third-party content.
- **Age rating questionnaire:**
  - answer **No** to everything about violence, gambling, mature content and web browsing;
  - if it asks about **contests**, answer **Yes** (the Gold Stars draw).
  - Expect a 4+ or 9+ rating. Both are fine.
- **Pricing:** Free.
- **Availability:** Nigeria. Add more countries only if you serve them.
- **Privacy policy URL:** `https://thenineenergy.com/privacy`

## 6. App Privacy ("nutrition label")

Apple asks what data the app collects. Answer to match the privacy policy:

| Data type                   | Collected | Linked to the user | Used for tracking | Purpose                                              |
| --------------------------- | --------- | ------------------ | ----------------- | ---------------------------------------------------- |
| Name, email, phone number   | Yes       | Yes                | No                | App functionality, customer support                  |
| Purchase history            | Yes       | Yes                | No                | App functionality                                    |
| User ID (customer ID)       | Yes       | Yes                | No                | App functionality                                    |
| Device ID (push token)      | Yes       | Yes                | No                | App functionality (sign-in security, notifications)  |
| Payment info (card numbers) | **No**    |                    |                   | Cards are entered on Paystack's page, not in the app |
| Location, contacts, photos  | No        |                    |                   |                                                      |

- "Do you or your partners use data for tracking?" **No.** The app has no ads and no tracking.

## 7. The version page (App Store › iOS App › 1.0)

### Screenshots

Upload from this folder. All 8 go in each size, in order 01 to 08.

| Apple's size box    | Folder                    | Size        |
| ------------------- | ------------------------- | ----------- |
| iPhone 6.9" display | `app-store/iphone-6.9in/` | 1320 × 2868 |
| iPhone 6.5" display | `app-store/iphone-6.5in/` | 1284 × 2778 |

Apple only requires the 6.9" set and scales it down for smaller iPhones. The 6.5" set is there
in case App Store Connect asks for it. Apple's iPad sizes aren't needed: the app is iPhone only.

The iPhone set is the same as the Play set, except slide 7, which shows **Face ID** instead
of the fingerprint.

### Text (character limits in brackets)

- **Name** (30): The Nine Energy
- **Subtitle** (30): Electricity, data and airtime
- **Promotional text** (170, you can change it any time without a review):
  Buy electricity tokens, data and airtime in seconds. Earn a gift point with every purchase.
- **Keywords** (100, comma-separated, no spaces):
  `electricity,prepaid meter,token,data,airtime,DStv,GOtv,bills,Nigeria,IKEDC,EKEDC`
- **Description:** the same text as Google Play, in `apps/mobile/docs/store-listing.md`.
- **Support URL:** `https://thenineenergy.com/contact`
- **Marketing URL:** `https://thenineenergy.com`
- **Copyright:** `2027` followed by the company's exact registered name (as on the CAC certificate)

### Build

Once GitHub has uploaded a build (see `GITHUB-RELEASES.md`), it appears here after Apple
processes it (10 to 30 minutes). Pick it under **Build**.

### App Review Information

- **Sign-in required:** Yes. Use the same reviewer account as Google Play: a normal customer
  account with no two-step sign-in, and ideally a small wallet balance such as ₦500.
- **Contact:** your name, phone and email for Apple to reach you during review.
- **Notes**, paste this:

  > The Nine Energy is a bill-payment app for Nigeria. Customers buy prepaid electricity
  > tokens, mobile airtime and data, and TV subscriptions. These are real-world services used
  > outside the app, so payments go through our licensed payment partner (Paystack), not
  > in-app purchase. The demo account has a ₦500 wallet balance. A ₦50 airtime purchase to
  > any Nigerian number shows the whole flow.
  >
  > Gold Stars is a free promotional prize draw run by The Nine Energy. Apple is not a sponsor
  > and is not involved in any way. Its rules are at https://thenineenergy.com/gold-stars-terms
  > (also linked in the app).

### Release

Choose **Manually release this version** for the first launch, so you control the day.

## 8. Test, then submit

1. **TestFlight:** after GitHub uploads a build, open App Store Connect › TestFlight.
   - Add yourself and staff under **Internal Testing** (up to 100 people, no review needed).
   - Testers install the free **TestFlight** app on their iPhone and accept the email invite.
2. On a real iPhone, check at least:
   - sign in, then Face ID;
   - fund the wallet;
   - buy airtime;
   - a push notification arrives;
   - delete account (with a throwaway account).
3. Then on the version page: **Add for Review › Submit**.

Apple usually answers within 1 to 2 days. If they reject, the message says which guideline and
what to change. Most first rejections are small (a missing note or screenshot). Fix it and
resubmit.

## Things Apple checks that the Play review doesn't

- [ ] **Gold Stars terms must say Apple isn't a sponsor** (guideline 5.3.2). Add this line to
      Admin › Content › Pages › Gold Stars terms: "Apple Inc. is not a sponsor of, and is not
      involved in, this promotion in any way." Check with your lawyer, as with the other terms.
- [ ] The app must work fully from the reviewer's account. Apple rejects apps that crash or
      show empty screens, so keep demo content (banners, What's new) on the live site.
- [ ] Every link in the app must open, including Terms, Privacy and Gold Stars terms.
- [ ] Don't mention Android or Google Play anywhere in the iPhone listing or screenshots.

## Before you submit: last checks (you)

- [ ] thenineenergy.com is live. In GitHub, the variable `MOBILE_API_URL` is set to it, or
      left unset, because the app uses it by default.
- [ ] Paystack and VTpass keys on the server are **live** keys.
- [ ] Admin › Integrations › Apple push is filled in, and a TestFlight phone got a notification.
- [ ] The reviewer account signs in on an iPhone with the TestFlight build.
- [ ] After approval, copy the App Store link (`https://apps.apple.com/app/id…`) into the
      GitHub variable `IOS_STORE_URL`. The next build's "Update now" button then opens it.

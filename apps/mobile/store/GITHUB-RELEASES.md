# One-click releases from GitHub to Google Play and the App Store

Once this is set up, releasing an update is:

1. GitHub › **Actions** › **Mobile release** › **Run workflow**, then choose **both**,
   **android** or **ios**.
2. About 20 minutes later:
   - the Android build is in **Play Console › Testing › Internal testing**;
   - the iPhone build is in **App Store Connect › TestFlight**.
3. Try it on your phone, then press **Promote to Production** (Play) and **Submit for Review**
   (Apple).

No PC build, no Mac, no Android Studio. GitHub's computers build, sign and upload. Nothing
goes to customers until you press the last button in each store, so a mistake can't reach
them by accident.

You set up each store once. Do Android first: it's ready now. iPhone can wait until Apple
approves your developer account. Until a store's keys are added, the workflow skips it and
leaves a note.

---

## Before you start

- [ ] **Play:** the app exists in Play Console, and you have uploaded **one** `.aab` by hand
      (`PLAY-STORE-SETUP.md` steps 1 to 3). Google won't accept the very first upload from
      a robot.
- [ ] **Apple:** the Developer Program is approved and the app exists in App Store Connect
      (`APP-STORE-SETUP.md` steps 1 to 4).
- [ ] You can sign in to GitHub as the owner of `dev-bulama/nineenergy`.

**Where the keys go.** Everything in this guide is added on one page: the repository on
github.com › **Settings** (top tab) › **Secrets and variables** › **Actions**.

That page has two tabs:

- **Secrets:** passwords and keys. Once saved, nobody can read them back, not even you. GitHub
  hides them in logs.
- **Variables:** plain settings, such as a web address.

To add one, click **New repository secret** (or **New repository variable**), type the
**Name** exactly as written here (capitals and underscores matter), paste the **Value**, then
**Add**.

> **Never paste these keys into chat, email, WhatsApp or a file in the repository.** They go
> only into that GitHub page, and into your password manager as a backup.

---

## Try the iPhone app online first (free, no Mac, no Apple account)

You can see the iPhone version running before paying Apple anything. GitHub builds it on a
cloud Mac, and **Appetize.io** runs it on a virtual iPhone in your web browser.

1. GitHub › **Actions** › **Mobile builds** (left list) › **Run workflow** › branch
   `claude/wizardly-thompson-2imlxq` › **Run workflow**.
2. Wait for the **iOS simulator build** job to go green (25 to 40 minutes). Android checks run
   in the same workflow.
3. Open the run › scroll to **Artifacts** › download **ios-simulator-app**. You get a zip
   with another zip inside: unzip once, and keep `NineEnergy-simulator.zip` as it is.
4. Go to `appetize.io` › sign up (free) › **Upload** › choose `NineEnergy-simulator.zip` ›
   platform **iOS**.
5. Click the app › pick an iPhone model › **Tap to play**. Use the mouse as your finger.
6. Sign in with a customer account on the **test site**: the build talks to
   `safiyadanchadi.com.ng` (or the repository variable `TEST_API_URL`, if you set one).

What a virtual iPhone can't show:

- **Push notifications** need a real iPhone and TestFlight.
- **Face ID** needs a real iPhone too. In Appetize, sign in with your password instead.
- Card payments open Paystack's page as normal; use Paystack **test** cards on the test site.

Appetize's free plan gives a limited number of minutes a month, enough for a few test
sessions. Each new build needs a new upload: Appetize keeps the same link if you use
**Update app** on the existing app instead of a fresh upload.

---

## Part A: Google Play (about 30 minutes)

You'll add 6 secrets.

### A1. The upload key file → `ANDROID_UPLOAD_KEYSTORE_BASE64`

This is the `nine-upload.keystore` file you made on your PC. GitHub stores text, so first turn
the file into text. In **CMD**:

```bat
cd %USERPROFILE%
```

```bat
certutil -encode nine-upload.keystore nine-upload-key.txt
```

```bat
type nine-upload-key.txt | clip
```

That copied the text. In GitHub, add a **secret**:

- Name: `ANDROID_UPLOAD_KEYSTORE_BASE64`
- Value: paste (Ctrl+V). The BEGIN and END lines can stay in.

Then delete the text copy. The keystore file itself stays where it is:

```bat
del nine-upload-key.txt
```

### A2. The key's passwords

Add three more **secrets**, using what you typed when you created the key. They're also in
`%USERPROFILE%\.gradle\gradle.properties`:

| Name                         | Value                             |
| ---------------------------- | --------------------------------- |
| `NINE_UPLOAD_STORE_PASSWORD` | the keystore password             |
| `NINE_UPLOAD_KEY_ALIAS`      | `nine-upload`                     |
| `NINE_UPLOAD_KEY_PASSWORD`   | the key password (often the same) |

### A3. Firebase for Android push → `GOOGLE_SERVICES_JSON`

1. Open `C:\dev\NineEnergy\apps\mobile\android\app\google-services.json` in Notepad. It's the
   file your APK builds already use.
2. Select all (Ctrl+A), copy.
3. Add a **secret**: Name `GOOGLE_SERVICES_JSON`, Value: paste.

Without it the app still works, but Android builds from GitHub get no push notifications.

### A4. Permission for GitHub to upload to Play → `PLAY_JSON_KEY`

Google needs a "robot account" (a service account) that is allowed to upload releases.

**In Google Cloud** (`console.cloud.google.com`, signed in with the Play Console owner
account):

1. Top bar › project picker › **New project**. Name it `nine-energy-play`, then **Create**, and
   make sure it's selected.
2. Search bar: **Google Play Android Developer API** › **Enable**.
3. Menu › **IAM & Admin** › **Service accounts** › **Create service account**.
   - Name: `github-play-upload`
   - **Create and continue**, skip the optional role steps, then **Done**.
4. Click the new account › **Keys** tab › **Add key** › **Create new key** › **JSON** ›
   **Create**. A `.json` file downloads.
5. Copy the account's email. It looks like
   `github-play-upload@nine-energy-play.iam.gserviceaccount.com`.

**In Play Console:**

6. **Users and permissions** › **Invite new users** › paste that email.
7. **App permissions** › **Add app** › The Nine Energy. Tick:
   - **View app information** (read-only);
   - **Release to testing tracks**;
   - **Release apps to production, exclude devices, and use Play App Signing** (only if you
     want GitHub to be able to release to production later; leave it off to keep that step
     manual).
8. **Invite user** › **Send invite**. Robot accounts are accepted automatically.

**In GitHub:**

9. Open the downloaded `.json` in Notepad, copy all of it, and add a **secret**:
   Name `PLAY_JSON_KEY`, Value: paste.
10. Delete the downloaded `.json` from your Downloads folder once it's saved in GitHub and your
    password manager.

Google can take **up to 24 hours** to activate a new robot account. If the first run says
"The caller does not have permission", wait and run it again.

### A5. Which website the app talks to → variable `MOBILE_API_URL`

The store build talks to `https://thenineenergy.com` unless you say otherwise.

- While thenineenergy.com isn't live yet, add a **variable** (Variables tab):
  Name `MOBILE_API_URL`, Value `https://safiyadanchadi.com.ng`.
- **Before the real launch**, change it to `https://thenineenergy.com`, or delete the
  variable.

### A6. Run it

1. GitHub › **Actions** tab › **Mobile release** (left list) › **Run workflow** (right) ›
   Which store: **android** › **Run workflow**.
2. Click the run that appears. You can watch each step. A green tick means it worked
   (about 15 to 20 minutes).
3. Play Console › **Testing › Internal testing**. The new release is there as a **draft**.
   Open it, **Review release** › **Start rollout to Internal testing**.
4. Testers on the internal list get the update through the Play Store on their phone.

**After the app passes its first Google review,** add a **variable** `PLAY_RELEASE_STATUS`
with the value `completed`. GitHub then rolls the internal test out straight away instead of
leaving a draft. Google doesn't allow that before the first review.

---

## Part B: App Store (about 45 minutes, after Apple approves your account)

You'll add 4 secrets and 1 variable.

### B1. An App Store Connect API key → `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8`

This lets GitHub sign the iPhone app and upload it to TestFlight.

1. `appstoreconnect.apple.com` › **Users and Access** › **Integrations** tab ›
   **App Store Connect API**.
   - The first time, the Account Holder must click **Request Access**, then accept.
2. **Team Keys** › **+** (Generate API Key).
   - Name: `GitHub`
   - Access: **Admin**. Apple only lets Admin keys create the signing certificate GitHub
     needs.
   - **Generate**.
3. On the page:
   - **Issuer ID** (above the table): copy it into a **secret** named `ASC_ISSUER_ID`.
   - **Key ID** (in the row): copy it into a **secret** named `ASC_KEY_ID`.
   - **Download** the key: a file named `AuthKey_XXXXXXXXXX.p8`. Apple lets you download it
     **only once**.
4. Open the `.p8` file in Notepad and copy everything, including the BEGIN and END lines.
   Add a **secret** named `ASC_KEY_P8` and paste it.
5. Keep the `.p8` in your password manager, then delete it from Downloads.

This is a different key from the push-notification key in `APP-STORE-SETUP.md`. Both are
`.p8` files, so name them clearly in your password manager.

### B2. Your Apple Team ID → variable `IOS_TEAM_ID`

developer.apple.com › Account › **Membership details** › Team ID (10 characters). Add it as a
**variable**, not a secret: Name `IOS_TEAM_ID`.

### B3. Firebase for iPhone push → `GOOGLE_SERVICE_INFO_PLIST`

The `GoogleService-Info.plist` from Firebase (`APP-STORE-SETUP.md` step 3). Open it in Notepad,
copy all of it, and add a **secret** named `GOOGLE_SERVICE_INFO_PLIST`.

### B4. Run it

1. **Actions** › **Mobile release** › **Run workflow** › **ios** › **Run workflow**.
2. The iPhone build takes 25 to 40 minutes.

   **Expect the very first iPhone run to fail at least once.** The iPhone version has never
   been built before, because that needs a Mac. If it goes red, send me the run's link or the
   last lines of the failed step. I'll fix it and you run it again.

3. When it's green: **App Store Connect › TestFlight**. The build appears after Apple
   processes it (10 to 30 minutes).
   - The first time, answer the export-compliance question if asked: "None of the
     algorithms mentioned above". The app's settings should already answer it.
4. Add testers under **Internal Testing**. They install with the TestFlight app.

### B5. After the app is live

Copy its App Store link (`https://apps.apple.com/app/id…`) into a **variable** named
`IOS_STORE_URL`. The "Update now" screen on iPhones then opens the right page.

---

## Part C: Every release after that

1. **Raise the version** for a new public release. It's one place for both apps:
   `apps/mobile/package.json` › `"version": "1.0.1"`. Ask me to do it, or edit it on
   github.com.
   - Build numbers go up automatically on every run, so you can upload many test builds of
     the same version.
   - Apple needs a new version number only after a version has gone live in the App Store.
2. **Actions › Mobile release › Run workflow › both.**
3. Test the builds from Internal testing and TestFlight on real phones.
4. **Play Console:** Internal testing › the release › **Promote release** › **Production** ›
   rollout. Tip: start at 20% of users, then raise it to 100% after a day.
5. **App Store Connect:** **+ Version** (for example 1.0.1) › pick the build › "What's new in
   this version" › **Add for Review**.

Optional for CMD users: pushing a tag also starts both stores:

```bat
cd C:\dev\NineEnergy
```

```bat
git tag mobile-v1.0.1
```

```bat
git push origin mobile-v1.0.1
```

---

## Every key and setting in one table

| Name                             | Kind     | Store | Where it comes from                                       |
| -------------------------------- | -------- | ----- | --------------------------------------------------------- |
| `ANDROID_UPLOAD_KEYSTORE_BASE64` | secret   | Play  | Your upload keystore, as text (A1)                        |
| `NINE_UPLOAD_STORE_PASSWORD`     | secret   | Play  | Keystore password (A2)                                    |
| `NINE_UPLOAD_KEY_ALIAS`          | secret   | Play  | `nine-upload` (A2)                                        |
| `NINE_UPLOAD_KEY_PASSWORD`       | secret   | Play  | Key password (A2)                                         |
| `GOOGLE_SERVICES_JSON`           | secret   | Play  | Firebase `google-services.json` (A3)                      |
| `PLAY_JSON_KEY`                  | secret   | Play  | Google Cloud service-account key (A4)                     |
| `ASC_KEY_ID`                     | secret   | Apple | App Store Connect API key ID (B1)                         |
| `ASC_ISSUER_ID`                  | secret   | Apple | App Store Connect issuer ID (B1)                          |
| `ASC_KEY_P8`                     | secret   | Apple | The API key's `.p8` file contents (B1)                    |
| `GOOGLE_SERVICE_INFO_PLIST`      | secret   | Apple | Firebase `GoogleService-Info.plist` (B3)                  |
| `IOS_TEAM_ID`                    | variable | Apple | Apple Team ID (B2)                                        |
| `MOBILE_API_URL`                 | variable | Both  | Optional: the live website, if not thenineenergy.com (A5) |
| `IOS_STORE_URL`                  | variable | Apple | Optional: the App Store link, once live (B5)              |
| `PLAY_RELEASE_STATUS`            | variable | Play  | Optional: `completed` after the first Google review (A6)  |

## If something goes wrong

| What the run says                                         | What to do                                                                     |
| --------------------------------------------------------- | ------------------------------------------------------------------------------ |
| "Android skipped" / "iOS skipped" note, grey              | A secret or variable from that part is missing or misspelt. Check the names.   |
| "The caller does not have permission" (Play)              | The robot account isn't active yet (wait up to 24 h), or step A4.7 was missed. |
| "Package not found: com.thenineenergy.app" (Play)         | Upload the first `.aab` by hand in Play Console (Before you start).            |
| "APK specifies a version code that has already been used" | Run it again: each run gets a new number.                                      |
| "Keystore was tampered with, or password was incorrect"   | Re-check `NINE_UPLOAD_STORE_PASSWORD` / `NINE_UPLOAD_KEY_PASSWORD`.            |
| Apple: "No signing certificate" / "not allowed to create" | The API key needs **Admin** access (B1.2).                                     |
| Apple: "No suitable application records were found"       | Create the app in App Store Connect first (`APP-STORE-SETUP.md` step 4).       |
| Anything else                                             | Send me the link to the run.                                                   |

## Good to know

- **Cost:** your repository is **public**, and GitHub's build computers (Mac included) are
  free for public repositories.
  - If you make it private, Linux minutes stay mostly free (2,000 a month on the free plan).
  - Mac minutes then count ten times, so about 5 iPhone builds a month fit in the free
    allowance. After that, about US$0.08 a minute (roughly $3 per iPhone build).
- **Public means anyone can read the code.** The keys stay safe either way, because secrets
  are never shown or given to copies of the repo. Making it private is a business choice:
  Settings › General › Danger Zone › Change visibility. Tell me first, so I can check
  hPanel still deploys.
- **Who can release:** anyone you give write access to the repository can press Run workflow.
  Give staff "Read" access unless they need to release.
- **Losing access:** if a key is lost or leaked, delete it in the store (Google Cloud key, App
  Store Connect key) and add a new one here. The upload keystore is the exception: if it's
  lost, ask Google to reset it (Play Console › App integrity).

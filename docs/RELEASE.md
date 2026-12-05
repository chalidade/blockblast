# Release guide — Neon Blocks (Android, iOS, web)

Builds run in GitHub Actions, so no Mac is needed.

**Status (5 Dec 2026):** Play Console app created and default store listing saved (text, icon,
feature graphic, 5 screenshots). Apple App ID `com.covatom.neonblocks` registered, App Store
Connect app created (Apple ID 6843156733), and the `APPLE_TEAM_ID` variable is set.
Remaining: the secrets in A2 and B2, then run the workflows.
 Steps marked **(you)** need your
own accounts, keys or payments and must be done by you; everything else is already
set up in this repo.

Repository settings live at **GitHub → blockblast → Settings → Secrets and variables → Actions**.
- *Secrets* are hidden (keys, passwords).
- *Variables* are visible (IDs that are not secret).

---

## A. Google Play

### A1. App in Play Console
Create the app "Neon Blocks: Block Puzzle Game" (Game, Free). Package name is set by the
first upload: `com.covatom.neonblocks`.

### A2. Upload key (you, once)
On your computer (Android Studio ships `keytool`):
```bash
keytool -genkey -v -keystore neon-upload.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload
base64 -w0 neon-upload.jks > neon-upload.b64      # macOS: base64 -i neon-upload.jks -o neon-upload.b64
```
Add four **secrets**: `ANDROID_KEYSTORE_BASE64` (contents of `neon-upload.b64`),
`ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` (`upload`), `ANDROID_KEY_PASSWORD`.
Back up `neon-upload.jks` and the passwords somewhere safe. With Play App Signing,
Google can reset a lost upload key, but it takes days.

### A3. Build
GitHub → Actions → **Release Android (AAB)** → Run workflow. Download the
`neon-blocks-aab-N` artifact.

### A4. First upload (you, once)
Play Console → Test and release → Testing → **Closed testing** → create track → upload
the `.aab` → accept **Play App Signing**. The very first upload must be manual.

### A5. 12 testers × 14 days
Personal accounts created after 13 Nov 2023 must keep at least 12 testers opted in to
the closed test for 14 days in a row before applying for production. Add testers by
email list or a Google Group, share the opt-in link, and ask them to open the game a
few times. Then: Dashboard → **Apply for production**.

### A6. Automatic uploads (optional)
Create a Google Cloud service account with access to this app in Play Console
(Users and permissions), download its JSON key and save it as the secret
`PLAY_SERVICE_ACCOUNT_JSON`. After that the workflow uploads each build to the track
you choose.

### A7. Play Console forms
Use `store/LISTING.md` and `docs/STORE_COMPLIANCE.md`: store listing, data safety,
ads declaration, advertising ID, content rating, target audience (18+ or 13+).

---

## B. Apple App Store (no Mac needed)

### B1. Team ID
developer.apple.com → Account → Membership details → **Team ID**. Save it as the
**variable** `APPLE_TEAM_ID`.

### B2. App Store Connect API key (you, once)
App Store Connect → Users and Access → Integrations → **App Store Connect API** →
Team Keys → generate a key with **Admin** access (needed to create signing
certificates automatically). Download the `.p8` file (it can be downloaded only once).
Add **secrets**: `APPSTORE_API_KEY_ID` (Key ID), `APPSTORE_ISSUER_ID` (Issuer ID),
`APPSTORE_API_PRIVATE_KEY` (full text of the `.p8`, including the BEGIN/END lines).

### B3. App record
Certificates, Identifiers & Profiles → Identifiers → App ID `com.covatom.neonblocks`
with the **In-App Purchase** capability. Then App Store Connect → Apps → **New App**:
iOS, name "Neon Blocks: Block Puzzle Game", bundle ID `com.covatom.neonblocks`,
SKU `neonblocks`.

### B4. Build and upload
GitHub → Actions → **Release iOS (TestFlight)** → Run workflow. The build appears in
TestFlight after Apple processes it (10–30 minutes). Answer the export-compliance
question once (the app uses no non-exempt encryption).

### B5. Submit
Fill in the App Store listing from `store/LISTING.md`, App Privacy
(`docs/STORE_COMPLIANCE.md`), age rating, and the three in-app purchases. Submit the
build together with the in-app purchases.

---

## C. Production ad and purchase IDs

Until these **variables** are set, store builds use Google test ads (the workflow
prints a warning):

| Variable | Where to find it |
|---|---|
| `ADMOB_ANDROID_APP_ID`, `ADMOB_IOS_APP_ID` | AdMob → Apps → App settings (contains `~`) |
| `ADMOB_ANDROID_BANNER`, `ADMOB_ANDROID_INTERSTITIAL`, `ADMOB_ANDROID_REWARDED` | AdMob → Apps → Android app → Ad units |
| `ADMOB_IOS_BANNER`, `ADMOB_IOS_INTERSTITIAL`, `ADMOB_IOS_REWARDED` | AdMob → Apps → iOS app → Ad units |
| `REVENUECAT_ANDROID_KEY`, `REVENUECAT_IOS_KEY` | RevenueCat → Project → API keys (public SDK keys `goog_…` / `appl_…`) |

In RevenueCat create the entitlement `vip` attached to `remove_ads_forever`.

---

## D. Web (play.covatom.com)

### D1. Ads — AdSense H5 Games Ads (you)
1. Sign up for AdSense with the site `covatom.com` and wait for approval.
2. Apply for H5 Games Ads access (by-application program).
3. Add `ads.txt` with your line to the root of **covatom.com** (`covatom.com/ads.txt`).
4. Set `VITE_ADSENSE_CLIENT=ca-pub-…` in `.env.web` (optionally `VITE_ADSENSE_TEST=true`
   first) and push. Rewarded ads then replace the free web boosters, and an
   interstitial can show between games. Remove Ads buyers see no interstitials.

### D2. Purchases: Supporter Pack (Gumroad + BorderPay)
One web product, **Supporter Pack** ($4.99 / Rp79.000): no web ads, boosters and revive
without videos, Obsidian Gold + 10 tokens. Web only: it never unlocks anything in the
store apps (Apple and Google require their own billing there).

- Card / PayPal (international) → Gumroad. The buyer gets a license key by email and
  pastes it into the Shop.
- QRIS / VA / e-wallet (Indonesia) → BorderPay. The Shop unlocks after paying and shows
  an `NB-XXXX-XXXX-XXXX` code for other devices.
- Both run through Covatom Pay, the shared server for all games:
  [covatom-play/pay](https://github.com/chalidade/covatom-play/tree/main/pay). Prices and the
  Gumroad product are in covatom-play's `games.json` (`pay` block of `neon-blocks`).

The game only needs `VITE_PAY_API` in `.env.web`. If the server can't be reached the web
Shop says purchases are available in the app.

Optional: a Trakteer button (donations only) can go on the portal home page.

# Neon Blocks: Combo Puzzle — Vite + TypeScript + Capacitor 8

**Main di browser:** https://play.covatom.com/neon-blocks/ · Android (AAB) · iOS (IPA) — satu kode untuk ketiganya.

Game puzzle block 8×8 (hybrid-casual) siap rilis ke **Google Play (AAB)** dan **App Store (IPA)**.
Monetisasi: AdMob (banner adaptif, interstitial anti-churn, rewarded) + RevenueCat IAP.

```
neon-block-blast/
├── src/
│   ├── main.ts                  # Bootstrap, lifecycle, alur monetisasi & retensi
│   ├── config.ts                # Semua ID/key dari .env + aturan iklan
│   ├── game/
│   │   ├── Engine.ts            # Loop fixed-timestep 60Hz, DPR canvas, state machine, input drag
│   │   ├── Board.ts             # Logika 8×8, prediksi line-clear, combo 3-pip, area clear
│   │   ├── Pieces.ts            # 35 polyomino, weighted bag generator, rotasi
│   │   ├── Renderer.ts          # Render 4 tema, partikel, floating text, flash, shake
│   │   ├── Themes.ts            # Cyber Neon, Minimalist Wood, Pastel Candy, Obsidian Gold
│   │   └── AudioSynth.ts        # SFX Web Audio prosedural + suspend saat background
│   ├── services/
│   │   ├── AdService.ts         # AdMob + UMP consent + iOS ATT
│   │   ├── PurchaseService.ts   # RevenueCat (beli, restore, kepemilikan)
│   │   ├── HapticService.ts     # Getaran Light/Medium/Heavy/Success
│   │   ├── AnalyticsService.ts  # Event bertipe, sink pluggable (Firebase dll.)
│   │   └── NotificationService.ts # 1 pengingat lokal 24 jam setelah sesi terakhir
│   ├── store/
│   │   ├── PlayerStore.ts       # Save game via @capacitor/preferences (offline)
│   │   └── Progression.ts       # Daily streak 7 hari + progress bar pasca-game
│   └── ui/OverlayManager.ts     # Modal Shop, Themes, Streak, Settings, Game Over, toast
├── scripts/patch-native.mjs     # Suntik AdMob ID, permission, SKAdNetwork, dll. ke android/ & ios/
├── native/ios/PrivacyInfo.xcprivacy
├── resources/                   # Ikon & splash sumber (ganti dengan desain final)
└── docs/                        # Snippet native, kepatuhan store, privacy policy
```

---

## 0. Prasyarat

| Kebutuhan | Versi |
|---|---|
| Node.js | **22+** (wajib untuk Capacitor 8) |
| Android Studio | Otter (2025.2) atau lebih baru, JDK 21, SDK 36 |
| Xcode (Mac saja) | 26+ untuk build iOS |
| Akun | Google Play Console ($25 sekali), Apple Developer ($99/tahun), AdMob, RevenueCat |

## 1. Jalankan di browser dulu

```bash
npm install
cp .env.example .env        # berisi Test ID resmi Google — aman
npm run dev                 # buka http://localhost:5173
npm test                    # 17 unit test logika game
```

Di browser, iklan dan IAP **disimulasikan**: overlay video 2 detik, dialog beli, dan placeholder banner.
Di HP asli, simulasi otomatis mati dan yang tampil iklan/IAP sungguhan.

## 1b. Versi web (GitHub Pages)

Setiap push ke branch `main` otomatis dibuild dan dideploy oleh `.github/workflows/deploy-pages.yml`.

**Sekali saja:** buka repo → **Settings → Pages → Build and deployment → Source: GitHub Actions**.

```bash
npm run build:web      # build versi web (mode "web", lihat .env.web)
npm run preview:web    # cek hasilnya di http://localhost:4173
```

Perbedaan versi web dibanding aplikasi:
- Tidak ada iklan dan pembelian (SDK AdMob dan toko aplikasi hanya ada di Android/iOS). Tombol harga di Shop berlabel **IN APP**.
- Sebagai gantinya, Bom dan Putar masing-masing **gratis 1× per run**, Revive gratis 1×, dan tema bisa langsung dibuka. Setelah itu pemain memakai token dari daily streak.
- Bisa dipasang ke layar utama HP ("Add to Home Screen") dan tetap jalan offline.
- Setelah aplikasi rilis, isi `VITE_PLAY_STORE_URL` dan `VITE_APP_STORE_URL` di `.env.web` supaya muncul tombol **GET APP**.

## 2. Ganti App ID (WAJIB sebelum `cap add`)

App ID sudah diset ke `com.covatom.neonblocks` di `capacitor.config.ts`.
ID ini menjadi **package name Play Store dan Bundle ID iOS secara permanen**, dan tidak bisa diubah setelah rilis.

## 3. Buat proyek native

```bash
npm run build
npx cap add android
npx cap add ios            # hanya di Mac
npm run native:patch       # suntik AdMob App ID, permission, SKAdNetwork, ATT, portrait lock
npm run assets             # generate semua ukuran ikon & splash dari folder resources/
npx cap sync
```

Untuk iOS: buka Xcode (`npx cap open ios`), lalu **drag `ios/App/App/PrivacyInfo.xcprivacy` ke grup "App"** (centang Target Membership: App).

## 4. Build & test

```bash
# Setiap kali kode web berubah:
npm run build && npx cap sync

# Android debug APK (install ke HP lewat USB)
cd android && ./gradlew assembleDebug
# → android/app/build/outputs/apk/debug/app-debug.apk
adb install -r app/build/outputs/apk/debug/app-debug.apk

# iOS
npx cap open ios           # Xcode → pilih device → Run ▶
```

## 5. Build rilis untuk store

### Kunci produksi
```bash
cp .env.example .env.production
```
Lalu isi `.env.production`:
- `VITE_ADMOB_TESTING=false`
- semua Ad Unit ID asli + `ADMOB_*_APP_ID` asli
- key RevenueCat (`goog_…`, `appl_…`)
- URL privacy policy

```bash
npm run build:prod && npm run native:patch:prod && npx cap sync
```

> ⚠️ **Jangan pernah klik iklan produksi sendiri.** Daftarkan HP abang sebagai *test device* di AdMob → Settings → Test devices.

### Android — signed AAB untuk Play Store
```bash
# Sekali saja: buat keystore. SIMPAN file + password-nya baik-baik, karena hilang = tidak bisa update app.
keytool -genkey -v -keystore neon-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias neon
```
Tambahkan konfigurasi signing di `android/app/build.gradle` (lihat `docs/NATIVE_SNIPPETS.md` §3), lalu:
```bash
cd android && ./gradlew bundleRelease
# → android/app/build/outputs/bundle/release/app-release.aab   ← upload ke Play Console
```
Aktifkan **Play App Signing** saat upload pertama.

### iOS — IPA untuk App Store
```bash
npx cap open ios
```
Di Xcode:
1. Signing & Capabilities → pilih Team.
2. Tambahkan capability **In-App Purchase**.
3. Pilih *Any iOS Device (arm64)* → **Product → Archive** → Distribute App → App Store Connect → Upload.

## 6. Setup AdMob

1. Buat 2 app (Android + iOS) di AdMob, lalu 3 Ad Unit per app: **Banner**, **Interstitial**, **Rewarded**.
2. **Privacy & messaging → GDPR**: buat pesan consent untuk kedua app. Pesan ini wajib supaya form UMP muncul di Eropa.
3. Juga buat pesan **US state regulations** dan pesan **IDFA explainer** untuk iOS.
4. Setelah app live di store, tautkan app di AdMob ke listing store-nya, lalu isi `app-ads.txt` di domain developer abang.

## 7. Setup RevenueCat

1. Buat project, lalu tambahkan app Play Store (pakai service account JSON) dan App Store (pakai In-App Purchase Key).
2. Buat 3 produk dengan ID **persis sama** di Play Console, App Store Connect, dan RevenueCat:

| Product ID | Harga | Tipe Play | Tipe App Store |
|---|---|---|---|
| `remove_ads_forever` | $2.99 | One-time product | Non-Consumable |
| `starter_pack_neon` | $1.99 | One-time product | Non-Consumable |
| `powerup_bundle_10` | $0.99 | One-time product | Consumable |

3. Buat entitlement **`vip`** dan attach ke `remove_ads_forever`.
4. Di RevenueCat (Product → edit), set `remove_ads_forever` dan `starter_pack_neon` sebagai **Non-consumable** supaya tidak di-consume di Android.
5. Test pembelian: di Android pakai **License testers** (Play Console), di iOS pakai **Sandbox tester** atau StoreKit config.

## 8. Analytics (opsional: Firebase)

```bash
npm i @capacitor-firebase/analytics firebase
```
```ts
// main.ts, setelah boot
import { FirebaseAnalytics } from '@capacitor-firebase/analytics';
Analytics.registerSink((name, params) => FirebaseAnalytics.logEvent({ name, params }));
```
Event yang dikirim: `session_start`, `game_start`, `game_over` (score, max_combo, duration_sec), `ad_impression` (ad_type, placement), `iap_purchase` (product_id, price), `theme_changed`, plus `booster_used`, `theme_unlocked`, `daily_streak_claimed`.

## 9. Aturan monetisasi yang sudah diimplementasikan

- **Banner adaptif** di bawah. Ruang minimal 60 px (atau setinggi banner sebenarnya) disediakan di bawah tombol booster, jadi banner tidak pernah menutupi dock. Untuk pengguna VIP, ruang ini dikembalikan.
- **Interstitial** hanya muncul saat *Play Again* jika semua syarat ini terpenuhi: bukan VIP, sudah ≥2 game, game ke-2/4/6…, dan ≥90 detik sejak interstitial terakhir. Tidak pernah muncul di game pertama.
- **Rewarded**: Revive (1× per run), Bom 3×3 (tap sel atau AUTO ke area terpadat), Rotate dock, dan unlock tema (3 video).
  - Spinner tampil saat iklan dimuat.
  - Saat offline atau tidak ada iklan, muncul toast plus tawaran membeli token.
- **Token**: jika token > 0, bom/rotate langsung dipakai tanpa video.
- **VIP**: gratis 1 bom setiap run dan otomatis membuka tema Obsidian Gold.

## 10. Checklist sebelum submit

Lihat **`docs/STORE_COMPLIANCE.md`**. Isinya: jawaban Data Safety (Play), App Privacy (Apple), rating konten, catatan reviewer, dan daftar penyebab penolakan yang umum.

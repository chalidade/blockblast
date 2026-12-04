# Checklist kepatuhan Play Store & App Store

## Sudah ditangani di kode

| Persyaratan | Di mana |
|---|---|
| Consent GDPR/UMP sebelum iklan dimuat | `AdService.gatherConsent()`. Jika gagal (misalnya offline), iklan tidak diminta lalu dicoba lagi saat app dibuka kembali |
| Tombol "Manage Consent" (wajib untuk pengguna EEA/UK) | Settings → muncul otomatis saat diwajibkan |
| iOS ATT (izin pelacakan) setelah UMP | `AdService.requestTrackingIfNeeded()` + `NSUserTrackingUsageDescription` |
| Tombol **Restore Purchases** (Apple Guideline 3.1.1) | Shop dan Settings |
| Link Privacy Policy di dalam app | Settings → Privacy Policy (`VITE_PRIVACY_POLICY_URL`) |
| Iklan tidak menutupi kontrol game | Ruang 60 px di bawah booster bar (kebijakan *Better Ads* / AdMob) |
| Tidak ada interstitial saat game pertama/sedang dimainkan | Hanya saat Play Again, dengan jeda ≥90 detik |
| Rewarded bersifat opt-in dan jelas imbalannya | Label AD dan judul imbalan di setiap tombol |
| Target SDK Android 36, min SDK 24 | Bawaan Capacitor 8 |
| Izin AD_ID (Android 13+) | `patch-native.mjs` |
| Izin notifikasi tidak diminta saat app pertama dibuka | Diminta setelah game ke-2 selesai |
| Privacy manifest iOS | `native/ios/PrivacyInfo.xcprivacy` |
| Export compliance | `ITSAppUsesNonExemptEncryption = false` |

## Google Play Console

**App content**
- **Ads**: *Yes, my app contains ads*
- **Target audience**: **18+**, atau 13+ jika abang yakin. **Jangan centang usia di bawah 13**, karena itu akan memicu Families Policy dan iklan harus memakai SDK bersertifikat Families.
- **Advertising ID**: *Yes*, tujuannya *Advertising or marketing* dan *Analytics*
- **Content rating (IARC)**: puzzle tanpa kekerasan. Jawab *Yes* untuk "digital purchases", hasilnya biasanya PEGI 3 / Everyone.

**Data safety** (sesuaikan jika abang menambah Firebase)

| Data | Dikumpulkan | Dibagikan | Tujuan |
|---|---|---|---|
| Device or other IDs (Advertising ID) | Ya | Ya (AdMob) | Advertising, Analytics, Fraud prevention |
| App interactions | Ya | Tidak | Analytics |
| Purchase history | Ya | Tidak (diproses RevenueCat sebagai processor) | App functionality |
| Crash logs / diagnostics | Ya (oleh Google Mobile Ads SDK) | Ya | Analytics |

- Data dienkripsi saat transit: **Ya**
- Pengguna dapat meminta penghapusan data: **Ya**, lewat email di privacy policy

**Testing track**: akun developer pribadi baru wajib menjalankan **closed testing dengan ≥12 tester selama 14 hari** sebelum bisa rilis Production. Mulailah closed test seawal mungkin.

## App Store Connect

**App Privacy** (Data Used to Track You):
- Identifiers → Device ID: *Used for tracking* → Third-Party Advertising
- Usage Data → Advertising Data: *Used for tracking* → Third-Party Advertising

**Data Not Linked to You**: Usage Data (Product Interaction) → Analytics; Purchases → App Functionality

**In-App Purchases**: buat ketiga produk, isi review screenshot (tangkapan layar Shop) dan deskripsi, lalu **submit IAP bersamaan dengan build pertama**.

**Catatan untuk reviewer (App Review Information → Notes)**:
> Neon Block Blast is an offline block puzzle. Ads are served by Google AdMob after UMP consent and ATT. Rewarded videos are optional and grant boosters (bomb/rotate/revive). "Remove Ads Forever" removes banner and interstitial ads; rewarded videos remain optional. Restore Purchases is available in Shop and Settings. No account or login is required.

**Age rating**: 4+. Isi "Simulated Gambling" dengan **None**; game ini tidak memiliki loot box.

## Penyebab penolakan yang paling sering (hindari)

1. Klik iklan sendiri, atau rilis dengan `VITE_ADMOB_TESTING=true` (iklan test di produksi).
2. Privacy policy berupa URL 404 atau tidak menyebut AdMob/RevenueCat. Gunakan `docs/privacy-policy.html`.
3. App ID AdMob tidak ditautkan ke listing store setelah rilis, sehingga fill rate rendah.
4. Belum ada `app-ads.txt` di domain developer. Ini tidak membuat app ditolak, tetapi pendapatan turun drastis.
5. Screenshot App Store memakai frame HP lain atau menampilkan iklan test.
6. Harga IAP di UI di-hardcode. Kode ini sudah memakai harga lokal dari store (`priceString`) dan baru memakai fallback jika store belum merespons.

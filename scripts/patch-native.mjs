#!/usr/bin/env node
/**
 * Injects AdMob / RevenueCat / store-compliance settings into the generated
 * native projects. Safe to run many times (idempotent).
 *
 *   npx cap add android && npx cap add ios
 *   node scripts/patch-native.mjs            # uses .env
 *   node scripts/patch-native.mjs --env .env.production
 *
 * Android: AdMob APPLICATION_ID meta-data, INTERNET / VIBRATE / POST_NOTIFICATIONS /
 *          AD_ID permissions, portrait lock, singleTop launchMode (RevenueCat).
 * iOS:     GADApplicationIdentifier, NSUserTrackingUsageDescription, 50 SKAdNetwork IDs,
 *          portrait lock, ITSAppUsesNonExemptEncryption=false, PrivacyInfo.xcprivacy copy.
 */
import { existsSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const envFlag = process.argv.indexOf('--env');
const envFile = join(root, envFlag > -1 ? process.argv[envFlag + 1] : '.env');

function readEnv(file) {
  const out = {};
  if (!existsSync(file)) return out;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return out;
}

const env = readEnv(envFile);
const ANDROID_APP_ID = env.ADMOB_ANDROID_APP_ID || 'ca-app-pub-3940256099942544~3347511713';
const IOS_APP_ID = env.ADMOB_IOS_APP_ID || 'ca-app-pub-3940256099942544~1458002511';

// Google's SKAdNetwork list (developers.google.com/admob/ios/3p-skadnetworks, updated 2026-01-30).
// Re-check that page before each major release and add any new IDs.
const SKADNETWORK_IDS = [
  'cstr6suwn9', '4fzdc2evr5', '2fnua5tdw4', 'ydx93a7ass', 'p78axxw29g', 'v72qych5uu', 'ludvb6z3bs',
  'cp8zw746q7', '3sh42y64q3', 'c6k4g5qg8m', 's39g8k73mm', 'wg4vff78zm', '3qy4746246', 'f38h382jlk',
  'hs6bdukanm', 'mlmmfzh3r3', 'v4nxqhlyqp', 'wzmmz9fp6w', 'su67r6k2v3', 'yclnxrl5pm', 't38b2kh725',
  '7ug5zh24hu', 'gta9lk7p23', 'vutu7akeur', 'y5ghdn5j9k', 'v9wttpbfk9', 'n38lu8286q', '47vhws6wlr',
  'kbd757ywx3', '9t245vhmpl', 'a2p9lx4jpn', '22mmun2rn5', '44jx6755aq', 'k674qkevps', '4468km3ulz',
  '2u9pt9hc89', '8s468mfl3y', 'klf5c3l5u5', 'ppxm28t8ap', 'kbmxgpxpgc', 'uw77j35x4d', '578prtvx9j',
  '4dzt52r2t5', 'tl55sbb4fm', 'c3frkrj4fj', 'e5fvkxwrpn', '8c4e2ghe7u', '3rd42ekr43', '97r2b46745',
  '3qcr597p9d',
].map((id) => `${id}.skadnetwork`);

const ATT_TEXT =
  'Your data will be used to show you more relevant ads and keep Neon Block Blast free to play.';

let changed = 0;
const log = (msg) => console.log(`  ✓ ${msg}`);

// ------------------------------------------------------------------ Android
function patchAndroid() {
  const file = join(root, 'android/app/src/main/AndroidManifest.xml');
  if (!existsSync(file)) return console.log('• android/ not found — run `npx cap add android` first (skipped)');
  console.log('Android: AndroidManifest.xml');
  let xml = readFileSync(file, 'utf8');
  const before = xml;

  // AdMob App ID (replace if present so .env changes propagate)
  const meta = `<meta-data android:name="com.google.android.gms.ads.APPLICATION_ID" android:value="${ANDROID_APP_ID}"/>`;
  if (xml.includes('com.google.android.gms.ads.APPLICATION_ID')) {
    xml = xml.replace(/<meta-data\s+android:name="com\.google\.android\.gms\.ads\.APPLICATION_ID"[^>]*\/>/, meta);
  } else {
    xml = xml.replace(/(<application[^>]*>)/, `$1\n\n        <!-- Google AdMob App ID -->\n        ${meta}\n`);
  }
  log(`AdMob APPLICATION_ID = ${ANDROID_APP_ID}`);

  const perms = [
    'android.permission.INTERNET',
    'android.permission.ACCESS_NETWORK_STATE',
    'android.permission.VIBRATE',
    'android.permission.POST_NOTIFICATIONS',
    'com.google.android.gms.permission.AD_ID',
  ];
  for (const p of perms) {
    if (!xml.includes(`android:name="${p}"`)) {
      xml = xml.replace('</manifest>', `    <uses-permission android:name="${p}" />\n</manifest>`);
    }
  }
  log('permissions: INTERNET, NETWORK_STATE, VIBRATE, POST_NOTIFICATIONS, AD_ID');

  // RevenueCat recommends singleTop so a purchase isn't cancelled when the app is re-opened from the launcher.
  xml = xml.replace('android:launchMode="singleTask"', 'android:launchMode="singleTop"');
  if (!xml.includes('android:screenOrientation')) {
    xml = xml.replace('android:name=".MainActivity"', 'android:name=".MainActivity"\n            android:screenOrientation="portrait"');
  }
  log('MainActivity: portrait, launchMode=singleTop');

  if (xml !== before) {
    writeFileSync(file, xml);
    changed++;
  }
}

// ---------------------------------------------------------------------- iOS
function plistUpsert(xml, key, valueXml) {
  const re = new RegExp(`<key>${key}</key>\\s*(<string>[^<]*</string>|<true/>|<false/>|<array>[\\s\\S]*?</array>)`);
  if (re.test(xml)) return xml.replace(re, `<key>${key}</key>\n\t${valueXml}`);
  const idx = xml.lastIndexOf('</dict>');
  return `${xml.slice(0, idx)}\t<key>${key}</key>\n\t${valueXml}\n${xml.slice(idx)}`;
}

function patchIOS() {
  const file = join(root, 'ios/App/App/Info.plist');
  if (!existsSync(file)) return console.log('• ios/ not found — run `npx cap add ios` on a Mac first (skipped)');
  console.log('iOS: Info.plist');
  let xml = readFileSync(file, 'utf8');
  const before = xml;

  xml = plistUpsert(xml, 'GADApplicationIdentifier', `<string>${IOS_APP_ID}</string>`);
  log(`GADApplicationIdentifier = ${IOS_APP_ID}`);
  xml = plistUpsert(xml, 'NSUserTrackingUsageDescription', `<string>${ATT_TEXT}</string>`);
  log('NSUserTrackingUsageDescription');

  // SKAdNetworkItems: merge with anything already present
  const existing = new Set([...xml.matchAll(/<string>([a-z0-9]+\.skadnetwork)<\/string>/g)].map((m) => m[1]));
  const all = [...new Set([...SKADNETWORK_IDS, ...existing])];
  const items = all.map((id) => `\t\t<dict>\n\t\t\t<key>SKAdNetworkIdentifier</key>\n\t\t\t<string>${id}</string>\n\t\t</dict>`).join('\n');
  xml = plistUpsert(xml, 'SKAdNetworkItems', `<array>\n${items}\n\t</array>`);
  log(`SKAdNetworkItems (${all.length} networks)`);

  const portrait = '<array>\n\t\t<string>UIInterfaceOrientationPortrait</string>\n\t</array>';
  xml = plistUpsert(xml, 'UISupportedInterfaceOrientations', portrait);
  xml = plistUpsert(xml, 'UISupportedInterfaceOrientations~ipad', '<array>\n\t\t<string>UIInterfaceOrientationPortrait</string>\n\t\t<string>UIInterfaceOrientationPortraitUpsideDown</string>\n\t</array>');
  xml = plistUpsert(xml, 'UIRequiresFullScreen', '<true/>');
  xml = plistUpsert(xml, 'ITSAppUsesNonExemptEncryption', '<false/>');
  xml = plistUpsert(xml, 'UIStatusBarStyle', '<string>UIStatusBarStyleLightContent</string>');
  log('portrait lock, full screen, light status bar, ITSAppUsesNonExemptEncryption=false');

  if (xml !== before) {
    writeFileSync(file, xml);
    changed++;
  }

  const privacySrc = join(root, 'native/ios/PrivacyInfo.xcprivacy');
  const privacyDst = join(root, 'ios/App/App/PrivacyInfo.xcprivacy');
  if (existsSync(privacySrc) && !existsSync(privacyDst)) {
    copyFileSync(privacySrc, privacyDst);
    log('PrivacyInfo.xcprivacy copied → drag it into the "App" group in Xcode (Target Membership: App)');
  }
}

console.log(`Patching native projects using ${envFile.replace(root + '/', '')}\n`);
patchAndroid();
patchIOS();
console.log(`\nDone (${changed} file${changed === 1 ? '' : 's'} updated).`);

/**
 * Central runtime configuration. All keys come from `.env` / `.env.production`
 * so production IDs can be swapped without touching game code.
 */
import { Capacitor } from '@capacitor/core';

const env = import.meta.env;

export const PLATFORM = Capacitor.getPlatform() as 'ios' | 'android' | 'web';
export const IS_NATIVE = Capacitor.isNativePlatform();
export const WEB_SIMULATE = !IS_NATIVE && env.VITE_WEB_SIMULATE !== 'false';
/** Public web build (GitHub Pages): no ad SDK, no store. Boosters fall back to limited free uses. */
export const IS_WEB_PUBLIC = !IS_NATIVE && !WEB_SIMULATE;
/** Store links shown on the web build (fill in after publishing). */
export const STORE_LINKS = {
  android: env.VITE_PLAY_STORE_URL ?? '',
  ios: env.VITE_APP_STORE_URL ?? '',
};

const pick = (android: string | undefined, ios: string | undefined) => (PLATFORM === 'ios' ? ios : android) ?? '';

export const AD_CONFIG = {
  testing: env.VITE_ADMOB_TESTING !== 'false',
  testDevices: (env.VITE_ADMOB_TEST_DEVICES ?? '')
    .split(',')
    .map((s: string) => s.trim())
    .filter(Boolean),
  bannerId: pick(env.VITE_ADMOB_ANDROID_BANNER, env.VITE_ADMOB_IOS_BANNER),
  interstitialId: pick(env.VITE_ADMOB_ANDROID_INTERSTITIAL, env.VITE_ADMOB_IOS_INTERSTITIAL),
  rewardedId: pick(env.VITE_ADMOB_ANDROID_REWARDED, env.VITE_ADMOB_IOS_REWARDED),
  /** Height reserved under the dock for the anchored banner (px). */
  bannerReservePx: 60,
  /** Interstitial anti-churn rules. */
  interstitialMinGames: 2,
  interstitialEveryNGames: 2,
  interstitialCooldownMs: 90_000,
};

export const REVENUECAT_KEY = pick(env.VITE_REVENUECAT_ANDROID_KEY, env.VITE_REVENUECAT_IOS_KEY);

export const PRIVACY_POLICY_URL = env.VITE_PRIVACY_POLICY_URL ?? '';

export const PRODUCTS = {
  removeAds: 'remove_ads_forever',
  starterPack: 'starter_pack_neon',
  powerups10: 'powerup_bundle_10',
} as const;

export type ProductId = (typeof PRODUCTS)[keyof typeof PRODUCTS];

/** Fallback price labels shown until the store returns localized prices. */
export const FALLBACK_PRICES: Record<ProductId, { price: string; value: number }> = {
  remove_ads_forever: { price: '$2.99', value: 2.99 },
  starter_pack_neon: { price: '$1.99', value: 1.99 },
  powerup_bundle_10: { price: '$0.99', value: 0.99 },
};

/** RevenueCat entitlement identifier that grants "no ads" (configure in RC dashboard). */
export const VIP_ENTITLEMENT = 'vip';

/** Score milestones shown in the post-game progress bar. */
export const SCORE_MILESTONES = [500, 1000, 2500, 5000, 7500, 10000, 15000, 20000, 30000, 50000, 75000, 100000];

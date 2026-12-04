#!/usr/bin/env bash
# Writes .env.production for store builds from GitHub repository variables/secrets.
# Ad unit IDs and RevenueCat public keys are not secret: store them as repository *variables*.
# Any missing AdMob value falls back to Google's official test IDs, and test ads stay on.
set -euo pipefail

TEST_MODE=false
# Sets variable $1 to its own value, or to fallback $2 (switching on test mode).
pick() {
  local name="$1" fallback="$2"
  if [ -z "${!name:-}" ]; then
    TEST_MODE=true
    printf -v "$name" '%s' "$fallback"
  fi
}

pick ADMOB_ANDROID_APP_ID ca-app-pub-3940256099942544~3347511713
pick ADMOB_ANDROID_BANNER ca-app-pub-3940256099942544/9214589741
pick ADMOB_ANDROID_INTERSTITIAL ca-app-pub-3940256099942544/1033173712
pick ADMOB_ANDROID_REWARDED ca-app-pub-3940256099942544/5224354917
pick ADMOB_IOS_APP_ID ca-app-pub-3940256099942544~1458002511
pick ADMOB_IOS_BANNER ca-app-pub-3940256099942544/2435281174
pick ADMOB_IOS_INTERSTITIAL ca-app-pub-3940256099942544/4411468910
pick ADMOB_IOS_REWARDED ca-app-pub-3940256099942544/1712485313

if [ "$TEST_MODE" = true ]; then
  echo "::warning::Some AdMob IDs are not set as repository variables — this build uses Google TEST ads."
fi

cat > .env.production <<ENV
VITE_ADMOB_TESTING=${TEST_MODE}
VITE_ADMOB_TEST_DEVICES=${ADMOB_TEST_DEVICES:-}
VITE_ADMOB_ANDROID_BANNER=${ADMOB_ANDROID_BANNER}
VITE_ADMOB_ANDROID_INTERSTITIAL=${ADMOB_ANDROID_INTERSTITIAL}
VITE_ADMOB_ANDROID_REWARDED=${ADMOB_ANDROID_REWARDED}
VITE_ADMOB_IOS_BANNER=${ADMOB_IOS_BANNER}
VITE_ADMOB_IOS_INTERSTITIAL=${ADMOB_IOS_INTERSTITIAL}
VITE_ADMOB_IOS_REWARDED=${ADMOB_IOS_REWARDED}
VITE_REVENUECAT_ANDROID_KEY=${REVENUECAT_ANDROID_KEY:-}
VITE_REVENUECAT_IOS_KEY=${REVENUECAT_IOS_KEY:-}
VITE_PRIVACY_POLICY_URL=https://play.covatom.com/neon-blocks/privacy-policy.html
VITE_WEB_SIMULATE=false
ADMOB_ANDROID_APP_ID=${ADMOB_ANDROID_APP_ID}
ADMOB_IOS_APP_ID=${ADMOB_IOS_APP_ID}
ENV
echo "Wrote .env.production (test ads: ${TEST_MODE})"

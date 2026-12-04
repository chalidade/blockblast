#!/usr/bin/env bash
# Builds the web bundle and generates + configures the native project for one platform.
#   scripts/ci/prepare-native.sh android|ios
set -euo pipefail
PLATFORM="$1"
npm run build:prod
npx cap add "$PLATFORM"
node scripts/patch-native.mjs --env .env.production
npx --yes @capacitor/assets@3 generate --"$PLATFORM" \
  --iconBackgroundColor '#070b14' --iconBackgroundColorDark '#070b14' \
  --splashBackgroundColor '#090d16' --splashBackgroundColorDark '#090d16'
npx cap sync "$PLATFORM"

#!/bin/sh
# Tests the project, publishes it to surge.sh and tests the published site.
# Usage: SURGE_DOMAIN=your-name.surge.sh npm run deploy
set -eu

: "${SURGE_DOMAIN:?Set SURGE_DOMAIN, for example your-name.surge.sh}"

npm run test:all
npm run build
npx surge ./dist "$SURGE_DOMAIN"
BASE_URL="https://$SURGE_DOMAIN" npx playwright test

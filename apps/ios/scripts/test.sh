#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ -n "${VERAMI_SIMULATOR_ID:-}" ]]; then
  destination="platform=iOS Simulator,id=$VERAMI_SIMULATOR_ID"
else
  destination='platform=iOS Simulator,name=iPhone 17 Pro'
fi
xcodebuild -project Verami.xcodeproj -scheme Verami -destination "$destination" \
  -derivedDataPath .build -parallel-testing-enabled NO \
  -resultBundlePath "TestResults/Verami-$(date +%Y%m%d-%H%M%S).xcresult" test

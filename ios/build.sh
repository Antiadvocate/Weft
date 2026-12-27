#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ $(xcrun --sdk iphoneos --show-sdk-version | cut -d. -f1) -lt 26 ]]; then
  export DEVELOPER_DIR="$(ls -d /Applications/Xcode_26*.app | sort -V | tail -1)/Contents/Developer"
fi
xcodebuild -version
node ios/bundle.mjs
node ios/test.mjs
app=build/Payload/Weft.app
cp ios/Info.plist "$app/"
plutil -replace CFBundleVersion -string "${GITHUB_RUN_NUMBER:-1}" "$app/Info.plist"
sips -z 120 120 public/icon-512.png --out "$app/AppIcon60x60@2x.png"
sips -z 180 180 public/icon-512.png --out "$app/AppIcon60x60@3x.png"
xcrun --sdk iphoneos swiftc -swift-version 5 -target arm64-apple-ios17.0 \
  -sdk "$(xcrun --sdk iphoneos --show-sdk-path)" -O ios/*.swift -o "$app/Weft"
plutil -lint "$app/Info.plist"
file "$app/Weft"
(cd build && ditto -c -k --keepParent Payload Weft.ipa)
unzip -t build/Weft.ipa

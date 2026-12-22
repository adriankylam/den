#!/usr/bin/env bash
# Screenshots with made-up data (Demo.swift), so a change to a screen can be looked at without
# an iPhone. Run by .github/workflows/ios-app.yml after the tests, with $SIM.
set -eu
APP=$(find ~/Library/Developer/Xcode/DerivedData -path '*Debug-iphonesimulator/Schnauzer.app' -maxdepth 6 | head -1)
xcrun simctl install "$SIM" "$APP"
mkdir -p ios/build/shots
shot() { xcrun simctl launch --terminate-running-process "$SIM" com.adrianlam.schnauzer "${@:2}"; sleep 6; xcrun simctl io "$SIM" screenshot "ios/build/shots/$1.png"; }
shot link
shot overview-good -demo good
xcrun simctl ui "$SIM" appearance dark
for t in overview stacks downloads activity; do shot "$t-dark" -demo problems -tab "$t"; done
shot server-dark -demo problems -server "Server A"
xcrun simctl ui "$SIM" appearance light
shot server -demo problems -server "Server A"
xcrun simctl ui "$SIM" content_size accessibility-large
shot overview-large-text -demo problems

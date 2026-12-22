# Pedigree for iPhone

A SwiftUI shell around the same web app as the website (bundled in the app), plus a native
people list with search.

- **Link**: on the web, My account › Link an iPhone shows a QR code. The code holds the server
  and a device token made by Collar (`cl1_...`); the app keeps it in the Keychain and sends it
  as a bearer token to `/api/app/v1/*` (an Access Bypass path). Pausing or removing someone in
  Kennel's People tab, or removing the phone in My account, ends the token.
- **People list** (`PeopleView.swift`): everyone in the chosen tree by surname, kept on the
  phone and brought up to date with the same "changed since" sync as the web app. Viewers only
  ever receive "Private" boxes for living people, and the list leaves those out.
- **Everything else** is the web app in a web view (`WebHost.swift`), served from
  `pedigree-app://localhost`, with `/api/v1/*` passed to the server with the device token. The
  page never sees the token.

Not yet: push notifications on the phone (needs Apple push from the Worker), widgets, iPad.

## Build

```sh
ios/scripts/bundle-web.sh       # copies public/ into ios/Web
cd ios && xcodegen generate     # makes Pedigree.xcodeproj
xcodebuild test -project Pedigree.xcodeproj -scheme Pedigree -destination 'platform=iOS Simulator,name=iPhone 16'
```

`.github/workflows/pedigree-ios.yml` builds and tests on every PR that touches `ios/`, `public/` or `packages/web/`
(free macOS minutes: the repo is public), and after each merge to main signs and uploads to
TestFlight. That needs the same four secrets as Dogear (`APPLE_TEAM_ID`, `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8`) and an App
Store Connect app record with the bundle id `com.adrianlam.pedigree`.

Repository secrets (not environment secrets). The API key needs the Admin role, because the
upload signs with Apple's cloud-managed distribution certificate. Build numbers are the
workflow run number plus 100, to stay above the builds from Pedigree's old repository. Each build shows in TestFlight once Apple has processed it; add yourself to an
Internal Testing group to install it.

**New-build alerts (Howl).** After each upload, the `howl` job in `pedigree-ios.yml` asks App Store
Connect every 30 s until the build can be installed from TestFlight (usually 5-15 minutes),
then sends one Howl alert with what changed since the last build and a link that opens
TestFlight. A failed build, upload or Apple processing sends a high-priority alert instead.
It needs one more repository secret, `HOWL_TOKEN` = a Howl app token (howl.adrianlam.com ›
Apps › New app, e.g. "TestFlight"); without it the job only logs. Script:
`tools/testflight-howl.mjs` (Dogear and Satchel have the same file).

# Shared iPhone code

Swift files that the iPhone apps compile in, listed in each app's `ios/project.yml`.

| File | What it is | Used by |
| --- | --- | --- |
| `PairLink.swift` | Reads a link code, and keeps the link in the Keychain | all four |
| `ScannerView.swift` | The camera, looking for a link code | all four |
| `PairView.swift` | The "Link this iPhone" screen | Dogear, Pedigree, Satchel |
| `WebAssets.swift` | Serves the bundled web app and passes `/api/*` to the server | Dogear, Pedigree, Satchel |

What differs between apps is in the app itself: `LinkedApp` (name, scheme, token shape, Keychain
name), `PairText` (the words on the pairing screen) and `WebSettings` (page policy, header, error
shape). Never change an app's `LinkedApp.id`: it names the Keychain item, so every linked iPhone
would have to be linked again.

A change here builds all four apps. `.github/workflows/ios-app.yml` is the shared build.

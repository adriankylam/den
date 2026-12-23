import SwiftUI

/// What the shared link code (ios/PairLink.swift at the top of the repo) needs to know about this app.
enum LinkedApp {
    static let name = "Pedigree"
    static let id = "com.adrianlam.pedigree"
    static let scheme = "pedigree"
    static let tokenPattern = #"^cl1_[A-Za-z0-9_-]{20,100}$"#
    /// Its extensions read the link too, from a shared Keychain group.
    static let sharesLink = false
}

/// The words on the shared pairing screen (ios/PairView.swift at the top of the repo).
enum PairText {
    static var help: LocalizedStringKey { "On a computer, open Pedigree, go to **My account** and choose **Link an iPhone**. Then scan the code it shows." }
    static let place = "My account"
}

/// What the shared web view code (ios/WebAssets.swift at the top of the repo) needs to know.
enum WebSettings {
    // The same policy as the website (public/_headers), for pages served from the app.
    static let csp = "default-src 'none'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data: blob: https://tile.openstreetmap.org; connect-src 'self'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"
    static let header = "X-Pedigree"
    /// Pages may also call /api/public/*, which goes to the server as it is.
    static let publicAPI = false

    /// An error in the shape this app's server sends.
    static func errorBody(_ code: String, _ message: String) -> Data {
        (try? JSONSerialization.data(withJSONObject: ["error": message, "code": code])) ?? Data()
    }

    /// Why this device was signed out, when that is what the server's 401 says.
    static func signedOut(_ body: Data) -> String? {
        guard let err = try? JSONDecoder().decode(APIError.self, from: body), err.code == "device_signin" else { return nil }
        return err.error ?? "This device was removed."
    }
}

import SwiftUI

/// The words on the shared pairing screen (ios/PairView.swift at the top of the repo).
enum PairText {
    static var help: LocalizedStringKey { "On a computer, open Dogear, go to **Settings › iPhone and iPad** and choose **Link a device**. Then scan the code it shows." }
    static let place = "Settings"
}

/// What the shared web view code (ios/WebAssets.swift at the top of the repo) needs to know.
enum WebSettings {
    // The same policy as the website (public/_headers), for pages served from the app.
    static let csp = "default-src 'none'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"
    static let header = "X-Dogear"
    /// Pages may also call /api/public/*, which goes to the server as it is.
    static let publicAPI = true

    /// An error in the shape this app's server sends.
    static func errorBody(_ code: String, _ message: String) -> Data {
        (try? JSONSerialization.data(withJSONObject: ["error": ["code": code, "message": message]])) ?? Data()
    }

    /// Why this device was signed out, when that is what the server's 401 says.
    static func signedOut(_ body: Data) -> String? {
        guard let err = try? JSONDecoder().decode(APIError.self, from: body), err.error.code == "device_signin" else { return nil }
        return err.error.message ?? "This device was removed."
    }
}

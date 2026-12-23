/// What the shared link code (ios/PairLink.swift at the top of the repo) needs to know about this app.
/// dg1_ tokens are the owner's; people invited to shared spaces get cl1_ tokens from Collar.
enum LinkedApp {
    static let name = "Dogear"
    static let id = "com.adrianlam.dogear"
    static let scheme = "dogear"
    static let tokenPattern = #"^(dg1_[A-Za-z0-9]{40}|cl1_[A-Za-z0-9_-]{43})$"#
    /// Its extensions read the link too, from a shared Keychain group.
    static let sharesLink = true
}

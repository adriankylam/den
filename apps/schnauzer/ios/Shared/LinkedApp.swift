/// What the shared link code (ios/PairLink.swift at the top of the repo) needs to know about this app.
enum LinkedApp {
    static let name = "Schnauzer"
    static let id = "com.adrianlam.schnauzer"
    static let scheme = "schnauzer"
    static let tokenPattern = #"^sz1_[A-Za-z0-9]{40}$"#
    /// Its extensions read the link too, from a shared Keychain group.
    static let sharesLink = true
}

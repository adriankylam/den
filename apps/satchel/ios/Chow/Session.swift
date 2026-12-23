import Foundation

@MainActor
final class Session: ObservableObject {
    @Published private(set) var link: PairLink?
    /// Set when the server says this device was removed, so the pairing screen can say why.
    @Published var notice: String?
    /// A web route ("#/r/<slug>") to open, from a notification or a link.
    @Published var openRoute: String?

    init() {
        link = Keychain.load().map(Self.moved)
    }

    /// Chow became Satchel on 18 Dec 2026 and chow.adrianlam.com was retired: move old links to
    /// the new address (same server, so the device token still works).
    private static func moved(_ link: PairLink) -> PairLink {
        guard link.server.host == "chow.adrianlam.com", let server = URL(string: "https://satchel.adrianlam.com") else { return link }
        let fixed = PairLink(server: server, token: link.token, name: link.name)
        Keychain.save(fixed)
        return fixed
    }

    @discardableResult
    func pair(with text: String) -> Bool {
        guard let parsed = PairLink.parse(text) else { return false }
        Keychain.save(parsed)
        notice = nil
        link = parsed
        return true
    }

    func open(url: URL) {
        if url.host == "pair" { pair(with: url.absoluteString) }
    }

    /// Forgets the link on this device. Recipes stay on the server; the copies here are cleared.
    func signOut(reason: String? = nil) {
        Keychain.delete()
        SharedBox.clear()
        WebHost.shared.reset()
        notice = reason
        link = nil
    }
}

import Foundation

@MainActor
final class Session: ObservableObject {
    @Published private(set) var link: PairLink?
    /// Set when the server says this device was removed, so the pairing screen can say why.
    @Published var notice: String?
    /// A web route ("#/t/<tree>/x/I1") to open, from a notification or a link.
    @Published var openRoute: String?

    init() {
        link = Keychain.load()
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

    /// Forgets the link on this device. The tree stays on the server; the copies here are cleared.
    func signOut(reason: String? = nil) {
        Keychain.delete()
        PeopleCache.clearAll()
        WebHost.shared.reset()
        notice = reason
        link = nil
    }
}

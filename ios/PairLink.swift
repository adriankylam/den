import Foundation
import Security

/// What a link code (QR) holds: <scheme>://pair?server=https://app.example.com&token=...&name=iPhone
/// Each app says its scheme and what its tokens look like in LinkedApp.
struct PairLink: Codable, Equatable {
    let server: URL
    let token: String
    let name: String

    /// Reads a link code. Only https servers are accepted (http only for localhost while testing).
    static func parse(_ text: String) -> PairLink? {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let parts = URLComponents(string: trimmed),
              parts.scheme == LinkedApp.scheme, parts.host == "pair" else { return nil }
        let items = Dictionary((parts.queryItems ?? []).map { ($0.name, $0.value ?? "") }, uniquingKeysWith: { a, _ in a })
        guard let serverText = items["server"], let server = URL(string: serverText),
              let host = server.host, !host.isEmpty,
              let token = items["token"], token.range(of: LinkedApp.tokenPattern, options: .regularExpression) != nil
        else { return nil }
        let local = host == "localhost" || host == "127.0.0.1"
        guard server.scheme == "https" || (server.scheme == "http" && local) else { return nil }
        guard server.path.isEmpty || server.path == "/" else { return nil }
        let name = (items["name"] ?? "").isEmpty ? "iPhone" : items["name"]!
        return PairLink(server: server, token: token, name: name)
    }
}

/// The device link lives in the Keychain (this device only, readable after the first unlock). An
/// app with extensions keeps it in a group they can all read. If that group isn't available (a
/// build signed without it), the link is kept in the app's own place and the extensions ask the
/// person to open the app.
enum Keychain {
    static let service = LinkedApp.id + ".link"

    /// "<team id>.<app id>.shared", worked out from where this app's own items go.
    static let group: String? = {
        guard LinkedApp.sharesLink else { return nil }
        let probe: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: LinkedApp.id + ".probe",
            kSecAttrAccount as String: "probe",
            kSecReturnAttributes as String: true,
        ]
        var out: AnyObject?
        var status = SecItemCopyMatching(probe as CFDictionary, &out)
        if status == errSecItemNotFound {
            var add = probe
            add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            status = SecItemAdd(add as CFDictionary, &out)
        }
        guard status == errSecSuccess, let attrs = out as? [String: Any],
              let own = attrs[kSecAttrAccessGroup as String] as? String,
              let dot = own.firstIndex(of: "."), own.distance(from: own.startIndex, to: dot) == 10 else { return nil }
        return String(own[..<dot]) + "." + LinkedApp.id + ".shared"
    }()

    private static func base() -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: "device"]
    }

    static func save(_ link: PairLink) {
        guard let data = try? JSONEncoder().encode(link) else { return }
        delete()
        var query = base()
        query[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        query[kSecValueData as String] = data
        if let group {
            var shared = query
            shared[kSecAttrAccessGroup as String] = group
            if SecItemAdd(shared as CFDictionary, nil) == errSecSuccess { return }
        }
        SecItemAdd(query as CFDictionary, nil)
    }

    /// Looks in every group this app or extension can read.
    static func load() -> PairLink? {
        var query = base()
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        guard SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        return try? JSONDecoder().decode(PairLink.self, from: data)
    }

    /// Moves a link saved by an older version into the shared group.
    static func shareIfNeeded() {
        guard let group, let link = load() else { return }
        var query = base()
        query[kSecAttrAccessGroup as String] = group
        query[kSecReturnAttributes as String] = true
        var out: AnyObject?
        if SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess { return }
        save(link)
    }

    static func delete() {
        SecItemDelete(base() as CFDictionary)
    }
}

import Foundation
import Security

// Shared by the app and its widget: the link to Schnauzer and the calls it allows.

/// What a link code (QR) holds: schnauzer://pair?server=https://schnauzer.example.com&token=sz1_...&name=iPhone
struct PairLink: Codable, Equatable {
    let server: URL
    let token: String
    let name: String

    /// Reads a link code. Only https servers are accepted (http only for localhost while testing).
    static func parse(_ text: String) -> PairLink? {
        guard let parts = URLComponents(string: text.trimmingCharacters(in: .whitespacesAndNewlines)),
              parts.scheme == "schnauzer", parts.host == "pair" else { return nil }
        let items = Dictionary((parts.queryItems ?? []).map { ($0.name, $0.value ?? "") }, uniquingKeysWith: { a, _ in a })
        guard let serverText = items["server"], let server = URL(string: serverText),
              let host = server.host, !host.isEmpty, server.path.isEmpty || server.path == "/",
              let token = items["token"],
              token.range(of: #"^sz1_[A-Za-z0-9]{40}$"#, options: .regularExpression) != nil else { return nil }
        let local = host == "localhost" || host == "127.0.0.1"
        guard server.scheme == "https" || (server.scheme == "http" && local) else { return nil }
        let name = items["name"] ?? ""
        return PairLink(server: server, token: token, name: name.isEmpty ? "iPhone" : name)
    }
}

/// The link lives in the Keychain (this device only, readable after the first unlock), in a group
/// that the app and its widget can both read. In a build signed without that group it is kept in
/// the app's own place, and the widget says to open Schnauzer.
enum Keychain {
    private static let service = "com.adrianlam.schnauzer.link"

    /// "<team id>.com.adrianlam.schnauzer.shared", worked out from where this app's own items go.
    private static let group: String? = {
        let probe: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "com.adrianlam.schnauzer.probe",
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
        return String(own[..<dot]) + ".com.adrianlam.schnauzer.shared"
    }()

    private static var base: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: "device"]
    }

    static func save(_ link: PairLink) {
        guard let data = try? JSONEncoder().encode(link) else { return }
        delete()
        var query = base
        query[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        query[kSecValueData as String] = data
        if let group {
            var shared = query
            shared[kSecAttrAccessGroup as String] = group
            if SecItemAdd(shared as CFDictionary, nil) == errSecSuccess { return }
        }
        SecItemAdd(query as CFDictionary, nil)
    }

    static func load() -> PairLink? {
        var query = base
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        guard SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        return try? JSONDecoder().decode(PairLink.self, from: data)
    }

    static func delete() { SecItemDelete(base as CFDictionary) }
}

enum SchnauzerError: Error, Equatable {
    case notLinked
    case server(Int)
}

/// Talks to /api/app/v1 with this device's key. It can read, and unlink itself. Nothing else.
struct APIClient {
    let link: PairLink
    var session: URLSession = .shared

    func status() async throws -> Status {
        try JSONDecoder().decode(Status.self, from: await send("GET", "status"))
    }

    func history(host: String, hours: Int) async throws -> [Point] {
        let query = [URLQueryItem(name: "host", value: host), URLQueryItem(name: "hours", value: String(hours))]
        return try JSONDecoder().decode(History.self, from: await send("GET", "history", query)).points
    }

    func unlink() async throws { _ = try await send("DELETE", "link") }

    private func send(_ method: String, _ path: String, _ query: [URLQueryItem] = []) async throws -> Data {
        var parts = URLComponents(url: link.server.appendingPathComponent("api/app/v1/" + path), resolvingAgainstBaseURL: false)!
        if !query.isEmpty { parts.queryItems = query }
        var request = URLRequest(url: parts.url!, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        request.httpMethod = method
        request.setValue("Bearer \(link.token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        let (data, response) = try await session.data(for: request)
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        // Only Schnauzer's own answer means "unlinked": Cloudflare's pages can be 401 or 403 too.
        if code == 401, (try? JSONDecoder().decode(Refusal.self, from: data))?.code == "not_linked" { throw SchnauzerError.notLinked }
        guard (200..<300).contains(code) else { throw SchnauzerError.server(code) }
        return data
    }

    private struct Refusal: Decodable { let code: String }
}

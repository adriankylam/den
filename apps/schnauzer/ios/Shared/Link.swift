import Foundation

// Shared by the app and its widget: the calls a link to Schnauzer allows.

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

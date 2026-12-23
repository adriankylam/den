import Foundation

// Shared by the app, its widget and its share sheet: the API client.

struct APIError: LocalizedError, Decodable {
    struct Body: Decodable { let code: String?; let message: String? }
    let error: Body
    var status: Int = 0
    var errorDescription: String? { error.message ?? "Something went wrong (\(status))" }
    enum CodingKeys: String, CodingKey { case error }
}

/// Talks to /api/app/v1 with this device's token.
struct APIClient {
    let link: PairLink
    var session: URLSession = .shared

    func request(_ method: String, _ path: String, query: [URLQueryItem] = [], json: Any? = nil) async throws -> Data {
        var parts = URLComponents(url: link.server.appendingPathComponent("api/app/v1/" + path), resolvingAgainstBaseURL: false)!
        if !query.isEmpty { parts.queryItems = query }
        var req = URLRequest(url: parts.url!)
        req.httpMethod = method
        req.setValue("Bearer \(link.token)", forHTTPHeaderField: "Authorization")
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        req.timeoutInterval = 20
        if let json {
            req.httpBody = try JSONSerialization.data(withJSONObject: json)
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        let (data, res) = try await session.data(for: req)
        let status = (res as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            var err = (try? JSONDecoder().decode(APIError.self, from: data)) ?? APIError(error: .init(code: nil, message: nil))
            err.status = status
            throw err
        }
        return data
    }

    /// Makes a page with a title and plain-text paragraphs. Returns its id.
    func createPage(title: String, text: String, parent: String? = nil) async throws -> String {
        let id = Self.newID()
        let blocks: [[String: Any]] = text
            .components(separatedBy: "\n")
            .map { line in ["id": Self.newID(10), "type": "p", "text": Self.escape(line)] }
        var body: [String: Any] = ["id": id, "title": title, "content": text.isEmpty ? [] : blocks]
        if let parent { body["parent_id"] = parent }
        _ = try await request("POST", "pages", json: body)
        return id
    }

    static func newID(_ n: Int = 16) -> String {
        let abc = Array("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789")
        return String((0..<n).map { _ in abc[Int.random(in: 0..<abc.count)] })
    }

    /// Block text is HTML: keep what was typed as plain text.
    static func escape(_ s: String) -> String {
        s.replacingOccurrences(of: "&", with: "&amp;")
            .replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;")
    }
}


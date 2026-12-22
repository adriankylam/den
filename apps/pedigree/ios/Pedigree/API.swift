import Foundation

/// An error answer from the Worker: { "error": "message", "code": "..." }.
struct APIError: LocalizedError, Decodable {
    let error: String?
    let code: String?
    var status: Int = 0
    var errorDescription: String? { error ?? "Something went wrong (\(status))" }
    enum CodingKeys: String, CodingKey { case error, code }
    init(error: String?, code: String?, status: Int = 0) { self.error = error; self.code = code; self.status = status }
}

/// GET /me: who this is and the trees they can open.
struct Me: Decodable {
    struct TreeInfo: Decodable, Identifiable, Hashable {
        let id: String
        let name: String
        let people: Int
        let role: String
        let person: String?
        let home: String?
    }
    let email: String
    let name: String
    let trees: [TreeInfo]
    let unread: Int
}

/// One record as the Worker sends it: raw GEDCOM, already cut down to what this person may see
/// ("stub" records are "Private" boxes that only keep their family links).
struct RawRecord: Decodable {
    let xref: String
    let type: String
    let rev: Int
    let gedcom: String
    let stub: Int?

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        xref = try c.decode(String.self, forKey: .xref)
        type = try c.decode(String.self, forKey: .type)
        rev = (try? c.decode(Int.self, forKey: .rev)) ?? 0
        gedcom = (try? c.decode(String.self, forKey: .gedcom)) ?? ""
        // 1/0 from the database, but accept true/false too.
        if let i = try? c.decodeIfPresent(Int.self, forKey: .stub) { stub = i }
        else if let b = try? c.decodeIfPresent(Bool.self, forKey: .stub) { stub = b ? 1 : 0 }
        else { stub = nil }
    }
    enum CodingKeys: String, CodingKey { case xref, type, rev, gedcom, stub }
}

/// GET /trees/:t/sync: records changed since a revision, in pages.
struct SyncPage: Decodable {
    let rev: Int
    let epoch: Int
    let vh: String
    let records: [RawRecord]
    let gone: [String]
    let more: Bool
    let next: FlexibleString?
    let reset: Bool?
}

/// "next" is an xref (first load) or a revision number (later loads), or null.
struct FlexibleString: Decodable {
    let value: String
    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if let s = try? c.decode(String.self) { value = s }
        else if let i = try? c.decode(Int.self) { value = String(i) }
        else { value = "" }
    }
}

/// Talks to /api/app/v1 with this device's token.
struct APIClient {
    let link: PairLink
    var session: URLSession = .shared

    func request(_ method: String, _ path: String, query: [URLQueryItem] = []) async throws -> Data {
        var parts = URLComponents(url: link.server.appendingPathComponent("api/app/v1/" + path), resolvingAgainstBaseURL: false)!
        if !query.isEmpty { parts.queryItems = query }
        var req = URLRequest(url: parts.url!)
        req.httpMethod = method
        req.setValue("Bearer \(link.token)", forHTTPHeaderField: "Authorization")
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        req.timeoutInterval = 30
        let (data, res) = try await session.data(for: req)
        let status = (res as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            var err = (try? JSONDecoder().decode(APIError.self, from: data)) ?? APIError(error: nil, code: nil)
            err.status = status
            throw err
        }
        return data
    }

    func me() async throws -> Me {
        try JSONDecoder().decode(Me.self, from: try await request("GET", "me"))
    }

    func sync(tree: String, since: Int, epoch: Int, vh: String, after: String?) async throws -> SyncPage {
        var q = [URLQueryItem(name: "since", value: String(since)), URLQueryItem(name: "epoch", value: String(epoch)), URLQueryItem(name: "vh", value: vh)]
        if let after { q.append(URLQueryItem(name: "after", value: after)) }
        return try JSONDecoder().decode(SyncPage.self, from: try await request("GET", "trees/\(tree)/sync", query: q))
    }
}

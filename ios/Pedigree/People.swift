import Foundation

/// What the native people list needs from one person's GEDCOM record. The person pages, charts
/// and editing are the web app's (the web view); this is only for a fast list and search.
struct PersonSummary: Codable, Identifiable, Hashable {
    let id: String          // xref, e.g. "I1"
    var given: String
    var surname: String
    var sex: String         // M, F or U
    var born: String?       // year text as recorded ("1880", "c. 1882")
    var died: String?
    var dead: Bool
    var isPrivate: Bool

    var fullName: String {
        if isPrivate { return "Private" }
        let n = [given, surname].filter { !$0.isEmpty }.joined(separator: " ")
        return n.isEmpty ? "(no name)" : n
    }
    var lifespan: String {
        switch (born, died) {
        case let (b?, d?): return "\(b)–\(d)"
        case let (b?, nil): return dead ? "\(b)–" : "b. \(b)"
        case let (nil, d?): return "d. \(d)"
        default: return ""
        }
    }
    /// Sorting key: surname, then given names (accents and case ignored).
    var sortKey: String { "\(surname)\u{1}\(given)".folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil) }
    var searchText: String { "\(given) \(surname) \(born ?? "") \(died ?? "")".folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil) }
}

enum Gedcom {
    /// Reads the parts of an INDI record the list shows. Handles "NAME Given /Surname/",
    /// GIVN/SURN, and BIRT/CHR/BAPM and DEAT/BURI/CREM dates (first one with a date wins).
    static func person(xref: String, gedcom: String, stub: Bool) -> PersonSummary {
        var given = "", surname = "", sex = "U"
        var born: String?, died: String?
        var dead = false
        var sawName = false
        var event: String?      // the level-1 tag we're inside
        var inFirstName = false
        for raw in gedcom.split(whereSeparator: \.isNewline) {
            let line = raw.trimmingCharacters(in: .whitespaces)
            let parts = line.split(separator: " ", maxSplits: 2, omittingEmptySubsequences: true).map(String.init)
            guard parts.count >= 2, let level = Int(parts[0]) else { continue }
            let tag = parts[1]
            let value = parts.count > 2 ? parts[2] : ""
            if level == 1 {
                event = tag
                inFirstName = false
                switch tag {
                case "NAME" where !sawName:
                    sawName = true
                    inFirstName = true
                    (given, surname) = splitName(value)
                case "SEX":
                    sex = ["M", "F"].contains(value.uppercased().prefix(1)) ? String(value.uppercased().prefix(1)) : "U"
                case "DEAT", "BURI", "CREM":
                    dead = true
                default: break
                }
            } else if level == 2 {
                if inFirstName && tag == "GIVN" && given.isEmpty { given = value }
                if inFirstName && tag == "SURN" && surname.isEmpty { surname = value }
                if tag == "DATE", let e = event {
                    if ["BIRT", "CHR", "BAPM"].contains(e), born == nil { born = year(value) }
                    if ["DEAT", "BURI", "CREM"].contains(e), died == nil { died = year(value) }
                }
            }
        }
        if stub { return PersonSummary(id: xref, given: "", surname: "", sex: "U", born: nil, died: nil, dead: false, isPrivate: true) }
        return PersonSummary(id: xref, given: given, surname: surname, sex: sex, born: born, died: died, dead: dead, isPrivate: false)
    }

    static func splitName(_ value: String) -> (String, String) {
        let pieces = value.components(separatedBy: "/")
        if pieces.count >= 3 {
            let given = (pieces[0] + " " + pieces[2...].joined(separator: " "))
                .split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
            return (given, pieces[1].trimmingCharacters(in: .whitespaces))
        }
        return (value.trimmingCharacters(in: .whitespaces), "")
    }

    /// "3 MAR 1880" -> "1880", "ABT 1882" -> "c. 1882", "BET 1882 AND 1884" -> "c. 1882".
    static func year(_ date: String) -> String? {
        let up = date.uppercased()
        guard let r = up.range(of: #"\b\d{3,4}\b"#, options: .regularExpression) else { return nil }
        let y = String(up[r])
        let approx = ["ABT", "CAL", "EST", "BEF", "AFT", "BET", "FROM", "TO", "INT"].contains { up.hasPrefix($0) }
        return approx ? "c. \(y)" : y
    }
}

/// One tree's people, kept on the device so the list shows at once; only changes are fetched.
struct PeopleCache: Codable {
    var tree: String
    var rev: Int = 0
    var epoch: Int = 0
    var vh: String = ""
    var people: [String: PersonSummary] = [:]

    static func file(_ tree: String) -> URL {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("people-\(tree).json")
    }

    static func load(_ tree: String) -> PeopleCache {
        guard let data = try? Data(contentsOf: file(tree)), let c = try? JSONDecoder().decode(PeopleCache.self, from: data) else {
            return PeopleCache(tree: tree)
        }
        return c
    }

    func save() {
        let url = Self.file(tree)
        try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        if let data = try? JSONEncoder().encode(self) { try? data.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication]) }
    }

    static func clearAll() {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        for f in (try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)) ?? [] where f.lastPathComponent.hasPrefix("people-") {
            try? FileManager.default.removeItem(at: f)
        }
    }

    /// Applies one sync page.
    mutating func apply(_ page: SyncPage) {
        if page.reset == true { people = [:] }
        for r in page.records where r.type == "INDI" {
            people[r.xref] = Gedcom.person(xref: r.xref, gedcom: r.gedcom, stub: (r.stub ?? 0) != 0)
        }
        for x in page.gone { people[x] = nil }
        epoch = page.epoch
        vh = page.vh
        if !page.more { rev = page.rev }
    }

    /// Fetches what changed. If what this person may see changed (a new role, someone died),
    /// it starts over, so the list never keeps a record they may no longer see.
    mutating func refresh(with api: APIClient) async throws {
        var startOver = false
        var since = rev
        var after: String?
        for _ in 0..<200 {
            let page = try await api.sync(tree: tree, since: since, epoch: epoch, vh: vh, after: after)
            if since > 0 && page.vh != vh && !vh.isEmpty && !startOver {
                startOver = true
                self = PeopleCache(tree: tree)
                since = 0; after = nil
                continue
            }
            if since == 0 && after == nil { people = [:] }
            apply(page)
            if page.reset == true { since = 0 } // the server started over (a new import)
            guard page.more, let next = page.next?.value else { break }
            if since == 0 { after = next } else { since = Int(next) ?? rev }
        }
        save()
    }
}

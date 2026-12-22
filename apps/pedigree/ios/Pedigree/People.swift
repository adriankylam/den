import Foundation

/// A GEDCOM date cut down to what birthdays and charts need: the first date given
/// ("BET 1882 AND 1884" -> 1882), and whether it was approximate.
struct GDate: Codable, Hashable {
    var y: Int?
    var m: Int?
    var d: Int?
    var approx: Bool = false

    static let months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"]
    static let names = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]

    /// Reads "3 MAR 1880", "ABT 1882", "MAR 1880", "@#DJULIAN@ 2 FEB 1960", "BET 1882 AND 1884".
    static func parse(_ text: String) -> GDate? {
        var up = text.uppercased().replacingOccurrences(of: #"@#D[A-Z ]+@"#, with: " ", options: .regularExpression)
        let approx = ["ABT", "CAL", "EST", "BEF", "AFT", "BET", "INT"].contains { up.trimmingCharacters(in: .whitespaces).hasPrefix($0) }
        if let r = up.range(of: " AND ") { up = String(up[..<r.lowerBound]) }
        if let r = up.range(of: " TO ") { up = String(up[..<r.lowerBound]) }
        let words = up.split(whereSeparator: { $0.isWhitespace || $0 == "(" }).map(String.init)
        var out = GDate(approx: approx)
        for (i, w) in words.enumerated() {
            if let mi = months.firstIndex(of: w) {
                out.m = mi + 1
                if i > 0, let d = Int(words[i - 1]), (1...31).contains(d) { out.d = d }
                if i + 1 < words.count, let y = Int(words[i + 1]) { out.y = y }
                break
            }
        }
        if out.y == nil, let w = words.first(where: { Int($0) != nil && $0.count >= 3 }) { out.y = Int(w) }
        if out.y == nil && out.m == nil { return nil }
        return out
    }

    /// "3 March 1880", "March 1880", "c. 1882".
    var text: String {
        var parts: [String] = []
        if let d { parts.append(String(d)) }
        if let m { parts.append(Self.names[m - 1]) }
        if let y { parts.append(String(y)) }
        return (approx ? "about " : "") + parts.joined(separator: " ")
    }
    var yearText: String? { y.map { approx ? "c. \($0)" : String($0) } }
}

/// What the native screens need from one person's GEDCOM record: names, dates, places and
/// family links. Editing, sources and comments are the web app's (the web view).
struct PersonSummary: Codable, Identifiable, Hashable {
    let id: String          // xref, e.g. "I1"
    var given: String
    var surname: String
    var sex: String         // M, F or U
    var born: String?       // year text as recorded ("1880", "c. 1882")
    var died: String?
    var dead: Bool
    var isPrivate: Bool
    var birth: GDate? = nil
    var death: GDate? = nil
    var birthPlace: String? = nil
    var deathPlace: String? = nil
    var famc: [String] = []  // families they're a child in (the first is their birth family)
    var fams: [String] = []  // families they're a partner in

    var initials: String {
        if isPrivate { return "?" }
        let w = [given.split(separator: " ").first.map(String.init), surname.isEmpty ? nil : surname].compactMap { $0 }
        return String(w.compactMap { $0.first }.prefix(2)).uppercased()
    }
    /// No death recorded and born less than 110 years ago (or no birth year at all).
    func isLiving(now: Date = Date()) -> Bool {
        if dead { return false }
        guard let y = birth?.y else { return true }
        return Calendar.current.component(.year, from: now) - y < 110
    }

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
        var birth: GDate?, death: GDate?, birthPlace: String?, deathPlace: String?
        var famc: [String] = [], fams: [String] = []
        var birthTag: String?, deathTag: String?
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
                case "FAMC":
                    if let x = pointer(value) { famc.append(x) }
                case "FAMS":
                    if let x = pointer(value) { fams.append(x) }
                default: break
                }
            } else if level == 2 {
                if inFirstName && tag == "GIVN" && given.isEmpty { given = value }
                if inFirstName && tag == "SURN" && surname.isEmpty { surname = value }
                if tag == "DATE", let e = event {
                    if ["BIRT", "CHR", "BAPM"].contains(e), born == nil { born = year(value); birth = GDate.parse(value); birthTag = e }
                    if ["DEAT", "BURI", "CREM"].contains(e), died == nil { died = year(value); death = GDate.parse(value); deathTag = e }
                }
                if tag == "PLAC", let e = event, !value.isEmpty {
                    if ["BIRT", "CHR", "BAPM"].contains(e), birthPlace == nil || (birthTag != "BIRT" && e == "BIRT") { birthPlace = value }
                    if ["DEAT", "BURI", "CREM"].contains(e), deathPlace == nil || (deathTag != "DEAT" && e == "DEAT") { deathPlace = value }
                }
            }
        }
        if stub { return PersonSummary(id: xref, given: "", surname: "", sex: "U", born: nil, died: nil, dead: false, isPrivate: true, famc: famc, fams: fams) }
        return PersonSummary(id: xref, given: given, surname: surname, sex: sex, born: born, died: died, dead: dead, isPrivate: false,
                             birth: birth, death: death, birthPlace: birthPlace, deathPlace: deathPlace, famc: famc, fams: fams)
    }

    static func pointer(_ v: String) -> String? {
        let t = v.trimmingCharacters(in: .whitespaces)
        guard t.hasPrefix("@"), t.hasSuffix("@"), t.count > 2 else { return nil }
        return String(t.dropFirst().dropLast())
    }

    /// A FAM record: the couple, their children, and the marriage date.
    static func family(xref: String, gedcom: String, stub: Bool) -> FamilySummary {
        var f = FamilySummary(id: xref, isPrivate: stub)
        var event: String?
        for raw in gedcom.split(whereSeparator: \.isNewline) {
            let parts = raw.trimmingCharacters(in: .whitespaces).split(separator: " ", maxSplits: 2, omittingEmptySubsequences: true).map(String.init)
            guard parts.count >= 2, let level = Int(parts[0]) else { continue }
            let tag = parts[1], value = parts.count > 2 ? parts[2] : ""
            if level == 1 {
                event = tag
                switch tag {
                case "HUSB": f.husb = pointer(value)
                case "WIFE": f.wife = pointer(value)
                case "CHIL": if let x = pointer(value) { f.children.append(x) }
                case "DIV", "ANUL": f.divorced = true
                default: break
                }
            } else if level == 2, tag == "DATE", event == "MARR", !stub, f.marriage == nil {
                f.marriage = GDate.parse(value)
            } else if level == 2, tag == "PLAC", event == "MARR", !stub, f.marriagePlace == nil {
                f.marriagePlace = value
            }
        }
        return f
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

struct FamilySummary: Codable, Identifiable, Hashable {
    let id: String
    var husb: String? = nil
    var wife: String? = nil
    var children: [String] = []
    var marriage: GDate? = nil
    var marriagePlace: String? = nil
    var divorced: Bool = false
    var isPrivate: Bool = false
    var partners: [String] { [husb, wife].compactMap { $0 } }
}

/// One tree's people, kept on the device so the list shows at once; only changes are fetched.
struct PeopleCache: Codable {
    var tree: String
    var rev: Int = 0
    var epoch: Int = 0
    var vh: String = ""
    var people: [String: PersonSummary] = [:]
    var families: [String: FamilySummary] = [:]

    // "tree2-": the copy now keeps dates, places and families too (older "people-" copies are dropped).
    static func file(_ tree: String) -> URL {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("tree2-\(tree).json")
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
        for f in (try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)) ?? [] where f.lastPathComponent.hasPrefix("people-") || f.lastPathComponent.hasPrefix("tree2-") {
            try? FileManager.default.removeItem(at: f)
        }
    }

    /// Applies one sync page.
    mutating func apply(_ page: SyncPage) {
        if page.reset == true { people = [:]; families = [:] }
        for r in page.records {
            if r.type == "INDI" { people[r.xref] = Gedcom.person(xref: r.xref, gedcom: r.gedcom, stub: (r.stub ?? 0) != 0) }
            if r.type == "FAM" { families[r.xref] = Gedcom.family(xref: r.xref, gedcom: r.gedcom, stub: (r.stub ?? 0) != 0) }
        }
        for x in page.gone { people[x] = nil; families[x] = nil }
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
            if since == 0 && after == nil { people = [:]; families = [:] }
            apply(page)
            if page.reset == true { since = 0 } // the server started over (a new import)
            guard page.more, let next = page.next?.value else { break }
            if since == 0 { after = next } else { since = Int(next) ?? rev }
        }
        save()
    }
}

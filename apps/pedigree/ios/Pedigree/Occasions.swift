import Foundation

/// A birthday, wedding anniversary or remembrance, on its next date.
struct Occasion: Identifiable, Hashable {
    enum Kind: String { case birthday, anniversary, remembrance }
    let id: String
    let kind: Kind
    let date: Date          // the next time it falls (start of that day)
    let days: Int           // 0 = today
    let years: Int?         // the age they turn, or the years married / since
    let people: [String]    // one person, or the couple
    let what: String        // "Turns 45", "45th anniversary", "Born 100 years ago"
}

enum Occasions {
    /// Everything in the next `within` days, soonest first. Living people's birthdays, living
    /// couples' anniversaries, and (kind .remembrance) the birthdays and deaths of people who
    /// have died. Private people are left out. 29 February falls on 28 February in other years.
    static func upcoming(_ cache: PeopleCache, now: Date = Date(), within: Int = 366, calendar: Calendar = .current) -> [Occasion] {
        let today = calendar.startOfDay(for: now)
        var out: [Occasion] = []

        func next(_ g: GDate?) -> (Date, Int, Int?)? {
            guard let g, let m = g.m, let d = g.d else { return nil }
            let thisYear = calendar.component(.year, from: today)
            for y in [thisYear, thisYear + 1] {
                var day = d
                if m == 2 && d == 29 && !isLeap(y) { day = 28 }
                guard let date = calendar.date(from: DateComponents(year: y, month: m, day: day)) else { continue }
                if date >= today {
                    let days = calendar.dateComponents([.day], from: today, to: date).day ?? 0
                    let years = (g.y != nil && !g.approx) ? y - g.y! : nil
                    return (date, days, years)
                }
            }
            return nil
        }

        for p in cache.people.values where !p.isPrivate {
            if case let (date, days, years)? = next(p.birth), days <= within {
                if p.isLiving(now: now) {
                    if years.map({ $0 >= 0 }) ?? true {
                        out.append(Occasion(id: "b-\(p.id)", kind: .birthday, date: date, days: days, years: years, people: [p.id],
                                            what: years.map { days == 0 ? "\($0) today" : "Turns \($0)" } ?? "Birthday"))
                    }
                } else {
                    out.append(Occasion(id: "rb-\(p.id)", kind: .remembrance, date: date, days: days, years: years, people: [p.id],
                                        what: years.map { "Born \($0) years ago" } ?? "Birthday"))
                }
            }
            if p.dead, case let (date, days, years)? = next(p.death), days <= within {
                out.append(Occasion(id: "rd-\(p.id)", kind: .remembrance, date: date, days: days, years: years, people: [p.id],
                                    what: years.map { "Died \($0) years ago" } ?? "Died on this day"))
            }
        }
        for f in cache.families.values where !f.isPrivate && !f.divorced {
            guard case let (date, days, years)? = next(f.marriage), days <= within else { continue }
            let partners = f.partners.compactMap { cache.people[$0] }
            if partners.contains(where: { $0.isPrivate }) || partners.isEmpty { continue }
            let together = partners.count == 2 && partners.allSatisfy { $0.isLiving(now: now) }
            out.append(Occasion(id: "m-\(f.id)", kind: together ? .anniversary : .remembrance, date: date, days: days, years: years, people: f.partners,
                                what: together ? (years.map { "\(ordinal($0)) anniversary" } ?? "Anniversary") : (years.map { "Married \($0) years ago" } ?? "Married on this day")))
        }
        return out.sorted { ($0.days, $0.kind.rawValue, $0.id) < ($1.days, $1.kind.rawValue, $1.id) }
    }

    static func isLeap(_ y: Int) -> Bool { (y % 4 == 0 && y % 100 != 0) || y % 400 == 0 }

    static func ordinal(_ n: Int) -> String {
        let tens = n % 100
        let suffix = (11...13).contains(tens) ? "th" : n % 10 == 1 ? "st" : n % 10 == 2 ? "nd" : n % 10 == 3 ? "rd" : "th"
        return "\(n)\(suffix)"
    }

    /// "Today", "Tomorrow", "In 5 days", "In 3 weeks", "In 4 months" (the date is beside it already).
    static func relative(_ o: Occasion) -> String {
        switch o.days {
        case 0: return "Today"
        case 1: return "Tomorrow"
        case 2...13: return "In \(o.days) days"
        case 14...59: return "In \(o.days / 7) weeks"
        default: return "In \(o.days / 30) months"
        }
    }

    /// "Today", "Tomorrow", "In 5 days", then "Sat 20 Dec".
    static func when(_ o: Occasion) -> String {
        switch o.days {
        case 0: return "Today"
        case 1: return "Tomorrow"
        case 2...6: return "In \(o.days) days"
        default:
            let f = DateFormatter()
            f.setLocalizedDateFormatFromTemplate("EEE d MMM")
            return f.string(from: o.date)
        }
    }
}

struct Union: Hashable {
    let family: String
    let partner: String?
    let children: [String]
}

/// Family links for the charts.
extension PeopleCache {
    func parents(of x: String) -> (father: String?, mother: String?) {
        guard let p = people[x], let f = p.famc.first.flatMap({ families[$0] }) else { return (nil, nil) }
        return (f.husb, f.wife)
    }
    /// Their partnerships: the other partner (if any) and the children, oldest first.
    func unions(of x: String) -> [Union] {
        guard let p = people[x] else { return [] }
        return p.fams.compactMap { families[$0] }.map { f in
            Union(family: f.id, partner: f.partners.first { $0 != x }, children: sortByBirth(f.children))
        }
    }
    func children(of x: String) -> [String] { unions(of: x).flatMap { $0.children } }
    func siblings(of x: String) -> [String] {
        guard let p = people[x], let f = p.famc.first.flatMap({ families[$0] }) else { return [] }
        return sortByBirth(f.children.filter { $0 != x })
    }
    func sortByBirth(_ xs: [String]) -> [String] {
        xs.enumerated().sorted { a, b in
            let ya = people[a.element]?.birth?.y ?? Int.max, yb = people[b.element]?.birth?.y ?? Int.max
            return ya != yb ? ya < yb : a.offset < b.offset
        }.map { $0.element }
    }
}

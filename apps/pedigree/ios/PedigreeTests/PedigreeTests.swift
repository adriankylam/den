import XCTest
@testable import Pedigree

final class PedigreeTests: XCTestCase {
    // The fixtures are real answers from the Worker (tests/fixtures/sample.ged, seen as a viewer),
    // so a change on the server side shows up here.
    private func fixture(_ name: String) throws -> Data {
        let url = Bundle(for: Self.self).url(forResource: name, withExtension: "json")!
        return try Data(contentsOf: url)
    }

    func testPairLinkAcceptsCollarTokens() {
        let token = "cl1_" + String(repeating: "aB3_-", count: 8) + "xyz"
        let link = PairLink.parse("pedigree://pair?server=https%3A%2F%2Fpedigree.example.com&token=\(token)&name=My%20iPhone")
        XCTAssertEqual(link?.server.absoluteString, "https://pedigree.example.com")
        XCTAssertEqual(link?.token, token)
        XCTAssertEqual(link?.name, "My iPhone")
    }

    func testPairLinkRejectsOthers() {
        let token = "cl1_" + String(repeating: "a", count: 43)
        XCTAssertNil(PairLink.parse("dogear://pair?server=https://x.example.com&token=\(token)"))
        XCTAssertNil(PairLink.parse("pedigree://pair?server=http://x.example.com&token=\(token)"))
        XCTAssertNil(PairLink.parse("pedigree://pair?server=https://x.example.com/path&token=\(token)"))
        XCTAssertNil(PairLink.parse("pedigree://pair?server=https://x.example.com&token=pg1_abc"))
        XCTAssertNotNil(PairLink.parse("pedigree://pair?server=http://localhost:8787&token=\(token)"))
    }

    func testMeDecodes() throws {
        let me = try JSONDecoder().decode(Me.self, from: fixture("me-viewer"))
        XCTAssertEqual(me.trees.count, 1)
        XCTAssertEqual(me.trees[0].role, "viewer")
        XCTAssertNil(me.trees[0].home)
    }

    func testSyncPageBuildsThePeopleList() throws {
        let page = try JSONDecoder().decode(SyncPage.self, from: fixture("sync-viewer"))
        XCTAssertFalse(page.more)
        XCTAssertNil(page.next?.value)
        var cache = PeopleCache(tree: "t")
        cache.apply(page)
        XCTAssertEqual(cache.rev, page.rev)
        let walter = try XCTUnwrap(cache.people["I1"])
        XCTAssertEqual(walter.given, "Walter James")
        XCTAssertEqual(walter.surname, "Hartley")
        XCTAssertEqual(walter.lifespan, "1880–1951")
        XCTAssertEqual(walter.sex, "M")
        // Living people are "Private" boxes for a viewer, with no name at all.
        let emma = try XCTUnwrap(cache.people["I9"])
        XCTAssertTrue(emma.isPrivate)
        XCTAssertEqual(emma.fullName, "Private")
    }

    func testDates() {
        XCTAssertEqual(Gedcom.year("3 MAR 1880"), "1880")
        XCTAssertEqual(Gedcom.year("ABT 1882"), "c. 1882")
        XCTAssertEqual(Gedcom.year("BET 1882 AND 1884"), "c. 1882")
        XCTAssertNil(Gedcom.year("Y"))
        XCTAssertEqual(Gedcom.splitName("John /Smith/ Jr").1, "Smith")
        XCTAssertEqual(Gedcom.splitName("John /Smith/ Jr").0, "John Jr")
    }

    func testDatesForBirthdays() {
        XCTAssertEqual(GDate.parse("3 MAR 1880"), GDate(y: 1880, m: 3, d: 3))
        XCTAssertEqual(GDate.parse("MAR 1880"), GDate(y: 1880, m: 3, d: nil))
        XCTAssertEqual(GDate.parse("ABT 1882"), GDate(y: 1882, m: nil, d: nil, approx: true))
        XCTAssertEqual(GDate.parse("BET 1882 AND 1884")?.y, 1882)
        XCTAssertEqual(GDate.parse("@#DJULIAN@ 2 FEB 1960"), GDate(y: 1960, m: 2, d: 2))
        XCTAssertNil(GDate.parse("Y"))
        XCTAssertEqual(GDate(y: 1880, m: 3, d: 3).text, "3 March 1880")
    }

    func testFamiliesAndLinks() throws {
        let page = try JSONDecoder().decode(SyncPage.self, from: fixture("sync-viewer"))
        var cache = PeopleCache(tree: "t")
        cache.apply(page)
        let f1 = try XCTUnwrap(cache.families["F1"])
        XCTAssertEqual(f1.husb, "I1")
        XCTAssertEqual(f1.wife, "I2")
        XCTAssertEqual(f1.marriage, GDate(y: 1906, m: 4, d: 12))
        XCTAssertEqual(cache.parents(of: "I3").father, "I1")
        XCTAssertEqual(cache.parents(of: "I3").mother, "I2")
        // Children oldest first: Thomas (1908) before Alice (1910), though Alice is listed first.
        XCTAssertEqual(cache.unions(of: "I1").first?.children, ["I3", "I4"])
        XCTAssertEqual(cache.siblings(of: "I3"), ["I4"])
        let walter = try XCTUnwrap(cache.people["I1"])
        XCTAssertEqual(walter.birth, GDate(y: 1880, m: 3, d: 3))
        XCTAssertEqual(walter.birthPlace, "Ballarat, Victoria, Australia")
        XCTAssertEqual(walter.initials, "WH")
        XCTAssertFalse(walter.isLiving())
    }

    func testUpcomingOccasions() throws {
        var cache = PeopleCache(tree: "t")
        cache.people["A"] = PersonSummary(id: "A", given: "Ann", surname: "Lee", sex: "F", born: "1990", died: nil, dead: false, isPrivate: false, birth: GDate(y: 1990, m: 12, d: 14))
        cache.people["B"] = PersonSummary(id: "B", given: "Bob", surname: "Lee", sex: "M", born: "1988", died: nil, dead: false, isPrivate: false, birth: GDate(y: 1988, m: 2, d: 29), fams: ["F"])
        cache.people["C"] = PersonSummary(id: "C", given: "Cy", surname: "Lee", sex: "M", born: "1900", died: "1970", dead: true, isPrivate: false, birth: GDate(y: 1900, m: 12, d: 20), death: GDate(y: 1970, m: 1, d: 5))
        cache.people["P"] = PersonSummary(id: "P", given: "", surname: "", sex: "U", born: nil, died: nil, dead: false, isPrivate: true)
        cache.people["A"]?.fams = ["F"]
        cache.families["F"] = FamilySummary(id: "F", husb: "B", wife: "A", marriage: GDate(y: 2015, m: 12, d: 13))
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: "Australia/Melbourne")!
        let now = cal.date(from: DateComponents(year: 2026, month: 12, day: 12, hour: 10))!
        let all = Occasions.upcoming(cache, now: now, calendar: cal)
        let ann = try XCTUnwrap(all.first { $0.id == "b-A" })
        XCTAssertEqual(ann.days, 2)
        XCTAssertEqual(ann.what, "Turns 36")
        let wedding = try XCTUnwrap(all.first { $0.id == "m-F" })
        XCTAssertEqual(wedding.kind, .anniversary)
        XCTAssertEqual(wedding.what, "11th anniversary")
        XCTAssertEqual(all.first?.id, "m-F") // soonest first
        // 29 February falls on 28 February in 2027.
        let bob = try XCTUnwrap(all.first { $0.id == "b-B" })
        XCTAssertEqual(cal.component(.day, from: bob.date), 28)
        XCTAssertEqual(all.first { $0.id == "rb-C" }?.kind, .remembrance)
        XCTAssertEqual(all.first { $0.id == "rd-C" }?.what, "Died 57 years ago")
        XCTAssertFalse(all.contains { $0.people.contains("P") })
        XCTAssertEqual(Occasions.ordinal(1), "1st")
        XCTAssertEqual(Occasions.ordinal(12), "12th")
        XCTAssertEqual(Occasions.ordinal(23), "23rd")
    }
}

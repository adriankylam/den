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
}

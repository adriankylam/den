import XCTest
@testable import Schnauzer

final class SchnauzerTests: XCTestCase {
    private let token = "sz1_" + String(repeating: "aB3x", count: 10)

    private func status(offline: Bool = false, down: Bool = false, problems: String = "[]") throws -> Status {
        try JSONDecoder().decode(Status.self, from: Data("""
        {"now":1797888060000,"at":1797888000000,"offline":\(offline),"report":{"v":1,"sources":{"portainer":true,"kuma":true,"sabnzbd":false},
        "hosts":[{"name":"NAS","online":null,"stats":{"cpu":10,"mem":20.5,"memTotal":null,"load":1,"cores":4,"uptime":60,"disks":[{"name":"System","percent":null,"size":1,"free":2}]},
        "stacks":[{"name":"kavita","containers":[{"name":"kavita","state":"running","health":null,"deployed":null}]}]},{"name":"Off","online":false,"stats":null,"stacks":[]}],
        "checks":[{"name":"Radarr","state":"\(down ? "down" : "up")","uptime":99.5}],"downloads":null},"problems":\(problems),"events":[]}
        """.utf8))
    }

    func testReadsALinkCode() throws {
        let link = try XCTUnwrap(PairLink.parse(" schnauzer://pair?server=https%3A%2F%2Fschnauzer.example.com&token=\(token)&name=My%20iPhone\n"))
        XCTAssertEqual(link.server.absoluteString, "https://schnauzer.example.com")
        XCTAssertEqual(link.token, token)
        XCTAssertEqual(link.name, "My iPhone")
    }

    func testRefusesBadCodes() {
        for bad in ["https://schnauzer.example.com", "schnauzer://pair?server=http%3A%2F%2Fschnauzer.example.com&token=\(token)",
                    "schnauzer://pair?server=https%3A%2F%2Fx.example&token=short", "schnauzer://pair?server=https%3A%2F%2Fx.example%2Fevil&token=\(token)",
                    "dogear://pair?server=https%3A%2F%2Fx.example&token=\(token)"] {
            XCTAssertNil(PairLink.parse(bad), bad)
        }
        XCTAssertNotNil(PairLink.parse("schnauzer://pair?server=http%3A%2F%2Flocalhost%3A8787&token=\(token)"))
    }

    func testSaysWhatNeedsAttention() throws {
        XCTAssertEqual(try status().headline, "All good")
        XCTAssertEqual(try status().silent, ["SABnzbd"])
        XCTAssertEqual(try status(down: true).headline, "1 problem")
        let problem = #"[{"key":"home","since":1797888000000,"level":"high","title":"Home is offline","text":"No report.","notified":true}]"#
        let off = try status(offline: true, down: true, problems: problem)
        XCTAssertEqual(off.headline, "Home is offline")
        XCTAssertEqual(off.attention.map(\.title), ["Home is offline"], "old app checks say nothing while home is offline")
    }

    func testBeforeTheFirstReport() throws {
        let empty = try JSONDecoder().decode(Status.self, from: Data(#"{"now":1,"at":null,"offline":null,"report":null,"problems":[],"events":[]}"#.utf8))
        XCTAssertEqual(empty.headline, "No report yet")
    }

    func testContainerWords() {
        func box(_ state: String, _ health: String? = nil) -> Container { Container(name: "x", state: state, health: health, deployed: nil) }
        XCTAssertEqual(box("running").look, .good)
        XCTAssertEqual(box("running", "unhealthy").words, "Unhealthy")
        XCTAssertEqual(box("exited").look, .stopped)
        XCTAssertEqual(box("restarting").look, .bad)
    }

    @MainActor
    func testSampleOpensAndCloses() async throws {
        let model = Model()
        try XCTSkipIf(model.link != nil, "this simulator is linked")
        model.showSample()
        XCTAssertTrue(model.demo)
        XCTAssertNotNil(model.status?.report)
        XCTAssertNil(Keychain.load(), "the sample is never saved as a link")
        let points = try await model.history(host: "Server A", hours: 24)
        XCTAssertFalse(points.isEmpty)
        await model.unlink()
        XCTAssertTrue(model.demo, "unlinking does nothing to the sample")
        model.leaveSample()
        XCTAssertFalse(model.demo)
        XCTAssertNil(model.link)
        XCTAssertNil(model.status)
    }

    func testFigures() {
        XCTAssertEqual(Words.bytes(5.2e12), "5.2 TB")
        XCTAssertEqual(Words.bytes(999), "999 B")
        XCTAssertEqual(Words.span(1140), "19 min")
        XCTAssertEqual(Words.span(864_000), "10 days")
        XCTAssertEqual(Words.percent(nil), "No data")
        XCTAssertEqual(Words.count(1, "server"), "1 server")
    }

    func testHistoryBreaksAtAGap() {
        let m = 60_000.0
        let points = [0, 5, 10, 60, 65].map { Point(at: $0 * m, cpu: 1, mem: nil) }
        XCTAssertEqual(HistoryChart.marks(points, hours: 24, value: \.cpu).map(\.run), [0, 0, 0, 1, 1])
        XCTAssertTrue(HistoryChart.marks(points, hours: 24, value: \.mem).isEmpty)
    }
}

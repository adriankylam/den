import Foundation

/// Made-up data: for looking around before linking, and for the screenshots GitHub takes. In debug
/// builds, launch with "-demo good" or "-demo problems", "-tab stacks" to pick the tab, and
/// "-server \"Server A\"" to open a server.
struct Demo {
    static let link = PairLink(server: URL(string: "https://schnauzer.example.com")!, token: "", name: "iPhone")

    let link: PairLink
    let status: Status
    let tab: Model.Tab
    let server: String?

    static func fromLaunch(_ args: [String] = ProcessInfo.processInfo.arguments) -> Demo? {
        func value(_ name: String) -> String? {
            guard let i = args.firstIndex(of: name), i + 1 < args.count else { return nil }
            return args[i + 1]
        }
        guard let kind = value("-demo") else { return nil }
        return Demo(link: link, status: sample(problems: kind == "problems"), tab: value("-tab").flatMap(Model.Tab.init) ?? .overview, server: value("-server"))
    }

    static func sample(problems: Bool) -> Status {
        let now = Date.now.timeIntervalSince1970
        func box(_ name: String, _ health: String? = "healthy") -> Container { Container(name: name, state: "running", health: health, deployed: now - 86_400 * 3) }
        func host(_ name: String, _ cpu: Double, _ mem: Double, _ disk: Double, _ stacks: [Stack]) -> Host {
            Host(name: name, online: true, stats: Stats(cpu: cpu, mem: mem, memTotal: 34e9, uptime: 864_000,
                disks: [Disk(name: "System", percent: 41, free: 540e9), Disk(name: "volume1", percent: disk, free: 5.2e12)]), stacks: stacks)
        }
        let hosts = [
            host("Server A", 22, 61, problems ? 91 : 72, [Stack(name: "media", containers: [box("radarr"), box("sonarr"), box("prowlarr")]), Stack(name: "tdarr", containers: [box("tdarr", problems ? "unhealthy" : "healthy")])]),
            host("Server B", 7, 38, 55, [Stack(name: "books", containers: [box("books")]), Stack(name: "tunnel", containers: [box("tunnel", nil)])]),
        ]
        let open = problems ? [
            Problem(key: "a", since: (now - 1500) * 1000, level: "normal", title: "tdarr is unhealthy", text: "On Server A, stack tdarr."),
            Problem(key: "b", since: (now - 7200) * 1000, level: "normal", title: "Server A: volume1 is 91% full", text: "A disk on Server A is filling up."),
        ] : []
        return Status(now: now * 1000, at: now * 1000, offline: false,
                      report: Report(sources: ["portainer": true, "kuma": true, "sabnzbd": true], hosts: hosts,
                                     checks: [Check(name: "Radarr", state: "up", uptime: 100), Check(name: "Tdarr", state: problems ? "down" : "up", uptime: 93.2)],
                                     downloads: Downloads(paused: false, speed: 68.2e6, items: 7, left: 1140)),
                      problems: open,
                      events: open.map { Event(at: $0.since, kind: "problem", title: $0.title, text: $0.text) }
                          + [Event(at: (now - 90_000) * 1000, kind: "cleared", title: "Home is back online", text: "Offline for 12 minutes.")])
    }

    static func points(hours: Int) -> [Point] {
        let now = Date.now.timeIntervalSince1970 * 1000
        return (0..<288).map { i in
            Point(at: now - Double(287 - i) * Double(hours) * 12_500, cpu: 25 + 15 * sin(Double(i) / 20) + Double(i % 7), mem: 60 + 4 * cos(Double(i) / 30))
        }
    }
}

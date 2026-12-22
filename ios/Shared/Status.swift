import Foundation

// What Schnauzer sends, and what it means. Times are milliseconds since 1970 unless noted.

struct Status: Codable, Equatable {
    let now: Double
    let at: Double?
    let offline: Bool?
    let report: Report?
    let problems: [Problem]
    let events: [Event]
}

struct Report: Codable, Equatable {
    let sources: [String: Bool]
    let hosts: [Host]
    let checks: [Check]
    let downloads: Downloads?
}

struct Host: Codable, Equatable, Identifiable {
    let name: String
    let online: Bool?
    let stats: Stats?
    let stacks: [Stack]
    var id: String { name }
    var containers: [Container] { stacks.flatMap(\.containers) }
}

struct Stats: Codable, Equatable {
    let cpu: Double?
    let mem: Double?
    let memTotal: Double?
    let uptime: Double? // seconds
    let disks: [Disk]
}

struct Disk: Codable, Equatable, Identifiable {
    let name: String
    let percent: Double?
    let free: Double?
    var id: String { name }
}

struct Stack: Codable, Equatable, Identifiable {
    let name: String
    let containers: [Container]
    var id: String { name }
}

struct Container: Codable, Equatable, Identifiable {
    let name: String
    let state: String
    let health: String?
    let deployed: Double? // seconds since 1970
    var id: String { name }

    enum Look { case good, waiting, stopped, bad }
    var look: Look {
        if health == "unhealthy" || state == "restarting" || state == "dead" { return .bad }
        if state != "running" { return .stopped }
        return health == "starting" ? .waiting : .good
    }
    var words: String {
        if health == "unhealthy" { return "Unhealthy" }
        switch state {
        case "running": return health == "starting" ? "Starting" : "Running"
        case "restarting": return "Restarting"
        case "exited": return "Stopped"
        case "created": return "Not started"
        case "paused": return "Paused"
        case "dead": return "Failed"
        case "removing": return "Being removed"
        default: return "Unknown"
        }
    }
}

struct Check: Codable, Equatable, Identifiable {
    let name: String
    let state: String
    let uptime: Double?
    var id: String { name }
    var words: String {
        switch state {
        case "up": return "Up"
        case "down": return "Down"
        case "pending": return "Checking"
        case "maintenance": return "Maintenance"
        default: return "Unknown"
        }
    }
}

struct Downloads: Codable, Equatable {
    let paused: Bool
    let speed: Double? // bytes a second
    let items: Double?
    let left: Double?  // seconds
}

struct Problem: Codable, Equatable {
    let key: String
    let since: Double
    let level: String
    let title: String
    let text: String
}

struct Event: Codable, Equatable {
    let at: Double
    let kind: String
    let title: String
    let text: String
}

struct History: Codable { let points: [Point] }
struct Point: Codable, Equatable {
    let at: Double
    let cpu: Double?
    let mem: Double?
    var date: Date { Date(timeIntervalSince1970: at / 1000) }
}

// MARK: - What needs attention

struct Attention: Equatable, Identifiable {
    let id: String
    let title: String
    let text: String
    let since: Date?
}

extension Status {
    var reported: Date? { at.map { Date(timeIntervalSince1970: $0 / 1000) } }
    var isOffline: Bool { offline == true }

    /// Schnauzer's open problems, then the apps Uptime Kuma can't reach. The same rule as the web
    /// page: while home is offline, old app checks say nothing.
    var attention: [Attention] {
        problems.map { Attention(id: $0.key, title: $0.title, text: $0.text, since: Date(timeIntervalSince1970: $0.since / 1000)) }
            + (isOffline ? [] : (report?.checks ?? []).filter { $0.state == "down" }
                .map { Attention(id: "check:" + $0.name, title: "\($0.name) is down", text: "Uptime Kuma can’t reach it.", since: nil) })
    }

    var headline: String {
        if report == nil { return "No report yet" }
        if isOffline { return "Home is offline" }
        let n = attention.count
        return n == 0 ? "All good" : Words.count(n, "problem")
    }

    /// Sources that didn't answer in the last report.
    var silent: [String] {
        let names = [("portainer", "Portainer"), ("kuma", "Uptime Kuma"), ("sabnzbd", "SABnzbd")]
        return names.filter { report?.sources[$0.0] == false }.map(\.1)
    }
}

enum Words {
    static func count(_ n: Int, _ one: String) -> String { "\(n) \(one)\(n == 1 ? "" : "s")" }

    static func percent(_ v: Double?) -> String { v.map { "\(Int($0.rounded()))%" } ?? "No data" }

    static func bytes(_ v: Double?) -> String {
        guard var n = v else { return "No data" }
        let units = ["B", "KB", "MB", "GB", "TB", "PB"]
        var i = 0
        while n >= 1000 && i < units.count - 1 { n /= 1000; i += 1 }
        return (n >= 100 || i == 0 ? String(Int(n.rounded())) : String(format: "%.1f", n)) + " " + units[i]
    }

    static func span(_ seconds: Double) -> String {
        let m = max(0, Int((seconds / 60).rounded()))
        if m < 1 { return "less than a minute" }
        if m < 60 { return "\(m) min" }
        return m / 60 < 48 ? "\(m / 60) hr" : "\(m / 1440) days"
    }

    static func ago(_ date: Date, now: Date = .now) -> String {
        let s = now.timeIntervalSince(date)
        return s < 60 ? "just now" : span(s) + " ago"
    }
}

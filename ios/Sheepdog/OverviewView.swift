import Charts
import SwiftUI

struct OverviewView: View {
    let status: Status

    var body: some View {
        Section {
            Label {
                Text(status.headline).font(.title2.bold())
            } icon: {
                Image(systemName: status.symbol).foregroundStyle(status.color)
            }
            .accessibilityAddTraits(.isHeader)
            ForEach(status.attention) { item in
                VStack(alignment: .leading, spacing: 2) {
                    Text(item.title).font(.headline)
                    Text(item.text + (item.since.map { " Started \(Words.ago($0))." } ?? "")).font(.subheadline).foregroundStyle(.secondary)
                }
            }
            if !status.silent.isEmpty && !status.isOffline {
                Text("No answer from \(status.silent.formatted(.list(type: .or))) in the last report.").font(.subheadline).foregroundStyle(.secondary)
            }
        }
        Section("Servers") {
            ForEach(status.report?.hosts ?? []) { host in
                NavigationLink(value: host.name) { ServerRow(host: host, offline: status.isOffline) }
            }
        }
    }
}

struct ServerRow: View {
    let host: Host
    let offline: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(host.name).font(.headline)
                Spacer()
                OnlineLabel(host: host, offline: offline)
            }
            if let stats = host.stats {
                Meter(name: "CPU", value: stats.cpu)
                Meter(name: "Memory", value: stats.mem)
                // The fullest disk is the one that matters here; the server's page has them all.
                if let disk = stats.disks.max(by: { ($0.percent ?? 0) < ($1.percent ?? 0) }) { Meter(name: "Fullest disk", value: disk.percent) }
            } else {
                Text("No load figures in the last report.").font(.subheadline).foregroundStyle(.secondary)
            }
        }
        .padding(.vertical, 4)
    }
}

struct OnlineLabel: View {
    let host: Host
    let offline: Bool

    var body: some View {
        let up = offline ? nil : host.online ?? (host.stats != nil ? true : nil)
        Label(up == nil ? "Unknown" : up! ? "Online" : "Offline", systemImage: up == nil ? "clock" : up! ? "checkmark" : "xmark")
            .font(.subheadline)
            .foregroundStyle(up == nil ? Color.secondary : up! ? Color.good : Color.bad)
    }
}

struct Meter: View {
    let name: String
    let value: Double?
    var detail: String?

    private var tint: Color { (value ?? 0) >= 95 ? .bad : (value ?? 0) >= 90 ? .warn : .accentColor }

    var body: some View {
        VStack(spacing: 3) {
            HStack(spacing: 4) {
                Text(name)
                Spacer()
                if (value ?? 0) >= 90 { Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(tint) }
                Text(Words.percent(value) + (detail.map { " · \($0)" } ?? "")).monospacedDigit()
            }
            .font(.subheadline)
            ProgressView(value: min(100, max(0, value ?? 0)), total: 100).tint(tint).accessibilityHidden(true)
        }
        .accessibilityElement(children: .combine)
    }
}

/// One server: every disk, and CPU and memory over a day, a week or a month.
struct ServerView: View {
    @EnvironmentObject private var model: Model
    let name: String
    @State private var hours = 24
    @State private var points: [Point] = []
    @State private var state = Load.loading
    private enum Load { case loading, ready, failed }

    private var host: Host? { model.status?.report?.hosts.first { $0.name == name } }

    var body: some View {
        List {
            if let stats = host?.stats {
                Section("Now") {
                    Meter(name: "CPU", value: stats.cpu)
                    Meter(name: "Memory", value: stats.mem, detail: stats.memTotal.map { "of \(Words.bytes($0))" })
                    ForEach(stats.disks) { disk in
                        Meter(name: disk.name == "System" ? "System disk" : "Disk \(disk.name)", value: disk.percent, detail: disk.free.map { "\(Words.bytes($0)) free" })
                    }
                    if let uptime = stats.uptime { LabeledContent("Up for", value: Words.span(uptime)) }
                }
            }
            Section("History") {
                Picker("Period", selection: $hours) {
                    Text("Day").tag(24); Text("Week").tag(168); Text("Month").tag(720)
                }
                .pickerStyle(.segmented)
                switch state {
                case .loading: ProgressView().frame(maxWidth: .infinity)
                case .failed: Text("Couldn’t load the history.").foregroundStyle(.secondary)
                case .ready where points.count < 2: Text("Not enough history yet. A point is saved every 5 minutes.").foregroundStyle(.secondary)
                case .ready:
                    HistoryChart(name: "CPU", points: points, hours: hours, value: \.cpu)
                    HistoryChart(name: "Memory", points: points, hours: hours, value: \.mem)
                }
            }
        }
        .navigationTitle(name)
        .navigationBarTitleDisplayMode(.inline)
        .task(id: hours) {
            state = .loading
            do {
                points = try await model.history(host: name, hours: hours)
                state = .ready
            } catch { if !Task.isCancelled { state = .failed } }
        }
    }
}

struct HistoryChart: View {
    let name: String
    let points: [Point]
    let hours: Int
    let value: KeyPath<Point, Double?>

    struct Mark: Identifiable { let id: Double; let date: Date; let value: Double; let run: Int }

    /// Splits the line where reports were missing, so a gap doesn't look like a steady value.
    static func marks(_ points: [Point], hours: Int, value: KeyPath<Point, Double?>) -> [Mark] {
        let gap = max(16 * 60_000, Double(hours) * 3_600_000 / 300 * 3)
        var run = 0
        var last: Double?
        return points.compactMap { p in
            guard let v = p[keyPath: value] else { return nil }
            if let last, p.at - last > gap { run += 1 }
            last = p.at
            return Mark(id: p.at, date: p.date, value: v, run: run)
        }
    }

    var body: some View {
        let marks = Self.marks(points, hours: hours, value: value)
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(name).font(.subheadline.weight(.semibold))
                Spacer()
                Text("Peak \(Words.percent(marks.map(\.value).max()))").font(.subheadline).foregroundStyle(.secondary)
            }
            Chart(marks) { mark in
                LineMark(x: .value("Time", mark.date), y: .value(name, mark.value), series: .value("Run", mark.run))
                    .lineStyle(StrokeStyle(lineWidth: 2, lineJoin: .round))
            }
            .chartYScale(domain: 0...100)
            .chartYAxis {
                AxisMarks(values: [0, 50, 100]) { axis in
                    AxisGridLine()
                    AxisValueLabel { if let v = axis.as(Int.self) { Text("\(v)%") } }
                }
            }
            .frame(height: 130)
        }
        .padding(.vertical, 4)
    }
}

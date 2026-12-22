import SwiftUI
import WidgetKit

// "All good" or what's wrong, on the Home Screen and Lock Screen. iOS decides how often it runs
// (about every 15 minutes at best), so it always says when the figures are from and stops
// claiming anything after an hour. Urgent news comes as a Howl alert instead.

struct Entry: TimelineEntry {
    let date: Date
    var status: Status?
    var message: String?
    var old = false
}

struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> Entry { Entry(date: .now, status: Self.sample) }

    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) {
        if context.isPreview { completion(placeholder(in: context)); return }
        Task { completion(await Self.load()) }
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        Task {
            let entry = await Self.load()
            var entries = [entry]
            if entry.status != nil { entries.append(Entry(date: entry.date.addingTimeInterval(3600), status: entry.status, old: true)) }
            completion(Timeline(entries: entries, policy: .after(entry.date.addingTimeInterval(15 * 60))))
        }
    }

    private static func load() async -> Entry {
        guard let link = Keychain.load() else { return Entry(date: .now, message: "Open Schnauzer to link it") }
        do { return Entry(date: .now, status: try await APIClient(link: link).status()) } catch SchnauzerError.notLinked {
            return Entry(date: .now, message: "Open Schnauzer to link it")
        } catch { return Entry(date: .now, message: "Can’t reach Schnauzer") }
    }

    private static let sample = Status(now: 0, at: Date.now.timeIntervalSince1970 * 1000, offline: false,
        report: Report(sources: [:], hosts: ["Server A", "Server B"].map { Host(name: $0, online: true, stats: nil, stacks: []) }, checks: [], downloads: nil), problems: [], events: [])
}

struct StatusWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: Entry

    private var symbol: String { entry.old ? "clock" : entry.status?.symbol ?? "questionmark.circle" }
    private var color: Color { entry.old ? .secondary : entry.status?.color ?? .secondary }
    private var headline: String { entry.old ? "No recent news" : entry.status?.headline ?? entry.message ?? "" }
    private var items: [Attention] { entry.old ? [] : entry.status?.attention ?? [] }

    var body: some View {
        content.containerBackground(.fill.tertiary, for: .widget)
    }

    @ViewBuilder private var content: some View {
        switch family {
        case .accessoryInline:
            Label(headline, systemImage: symbol)
        case .accessoryCircular:
            ZStack {
                AccessoryWidgetBackground()
                VStack(spacing: 0) {
                    Image(systemName: symbol).font(.title3)
                    if !items.isEmpty { Text("\(items.count)").font(.headline) }
                }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(headline)
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 1) {
                Label(headline, systemImage: symbol).font(.headline).lineLimit(1)
                if let first = items.first { Text(first.title).lineLimit(1) }
                asOf
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        default:
            VStack(alignment: .leading, spacing: 5) {
                Image(systemName: symbol).font(.title2).foregroundStyle(color).accessibilityHidden(true)
                Text(headline).font(.headline).minimumScaleFactor(0.8)
                ForEach(items.prefix(family == .systemSmall ? 2 : 3)) { Text($0.title).font(.caption).lineLimit(family == .systemSmall ? 2 : 1) }
                if items.isEmpty, !entry.old, let hosts = entry.status?.report?.hosts {
                    Text("\(hosts.filter { $0.online != false }.count) of \(Words.count(hosts.count, "server")) online").font(.caption).foregroundStyle(.secondary)
                }
                Spacer(minLength: 0)
                asOf.font(.caption2).foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    @ViewBuilder private var asOf: some View {
        if let at = entry.status?.reported { Text("As of \(at.formatted(date: .omitted, time: .shortened))") }
    }
}

@main
struct SchnauzerWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "SchnauzerStatus", provider: Provider()) { StatusWidgetView(entry: $0) }
            .configurationDisplayName("Home status")
            .description("Whether your servers are all good, or what needs attention.")
            .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryCircular, .accessoryInline])
    }
}

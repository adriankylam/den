import SwiftUI
import WidgetKit

// "Calendar" on the Home Screen and the Lock Screen: the next thing in the family calendar, and
// on bigger sizes the rest of the week (events, trips, birthdays, parcels, holidays). Reads
// GET /api/app/v1/calendar/week (src/calendar.js weekAhead). Tapping opens the Calendar tab.

struct CalWeek: Decodable {
    let today: String
    let days: [CalDay]
}

struct CalDay: Decodable {
    let day: String
    let items: [CalItem]
}

struct CalItem: Decodable, Identifiable {
    let id: String
    let kind: String
    let title: String
    let all_day: Bool
    let start_time: String?
    let color: String?
    let place: String?
}

/// One line in the widget: an item and the day it falls on.
struct CalLine: Identifiable {
    let day: String
    let item: CalItem
    var id: String { "\(day)/\(item.id)" }
}

extension APIClient {
    func calendarWeek() async throws -> CalWeek {
        let data = try await request("GET", "calendar/week")
        return try JSONDecoder().decode(CalWeek.self, from: data)
    }
}

enum CalWords {
    static let colors: [String: Color] = [
        "blue": Color(red: 0.23, green: 0.44, blue: 0.85), "purple": Color(red: 0.49, green: 0.23, blue: 0.93),
        "teal": Color(red: 0.03, green: 0.57, blue: 0.70), "green": Color(red: 0.09, green: 0.64, blue: 0.29),
        "orange": Color(red: 0.92, green: 0.35, blue: 0.05), "red": Color(red: 0.86, green: 0.15, blue: 0.15),
        "pink": Color(red: 0.86, green: 0.15, blue: 0.47), "grey": Color(red: 0.39, green: 0.45, blue: 0.55),
    ]
    static func color(_ x: CalItem) -> Color {
        switch x.kind {
        case "event": return colors[x.color ?? ""] ?? colors["blue"]!
        case "trip", "flight": return Color(red: 0.40, green: 0.64, blue: 0.05)
        case "birthday": return colors["pink"]!
        case "parcel": return Color(red: 0.63, green: 0.38, blue: 0.03)
        case "holiday": return colors["orange"]!
        default: return colors["grey"]!
        }
    }
    static func icon(_ x: CalItem) -> String {
        switch x.kind {
        case "trip": return "🧳 "
        case "birthday": return "🎂 "
        case "parcel": return "📦 "
        default: return ""
        }
    }
    /// "9:15am", or nil for all-day things.
    static func time(_ x: CalItem) -> String? {
        guard !x.all_day, let t = x.start_time, t.count >= 5, let h = Int(t.prefix(2)), let m = Int(t.dropFirst(3).prefix(2)) else { return nil }
        return "\(h % 12 == 0 ? 12 : h % 12)\(m > 0 ? String(format: ":%02d", m) : "")\(h < 12 ? "am" : "pm")"
    }
    static func dayLabel(_ day: String, today: String) -> String {
        if day == today { return "Today" }
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_AU")
        f.timeZone = TimeZone(identifier: "Australia/Melbourne")
        f.dateFormat = "yyyy-MM-dd"
        guard let d = f.date(from: day), let t = f.date(from: today) else { return day }
        if Calendar.current.dateComponents([.day], from: t, to: d).day == 1 { return "Tomorrow" }
        f.dateFormat = "EEE d MMM"
        return f.string(from: d)
    }
    /// Melbourne time now as "HH:mm", to skip today's events that have started.
    static func nowHM() -> String {
        let f = DateFormatter()
        f.timeZone = TimeZone(identifier: "Australia/Melbourne")
        f.dateFormat = "HH:mm"
        return f.string(from: Date())
    }
}

struct CalEntry: TimelineEntry {
    let date: Date
    let week: CalWeek?
    let problem: String?

    /// What's still to come: today's timed events that haven't started, then everything after.
    var lines: [CalLine] {
        guard let week else { return [] }
        let now = CalWords.nowHM()
        var out: [CalLine] = []
        for d in week.days {
            for x in d.items {
                if d.day == week.today, !x.all_day, let t = x.start_time, t < now { continue }
                out.append(CalLine(day: d.day, item: x))
            }
        }
        return out
    }
    /// The next timed event if there is one today or tomorrow, otherwise the first line.
    var next: CalLine? {
        let l = lines
        return l.first { !$0.item.all_day && $0.item.kind == "event" } ?? l.first
    }
}

struct CalProvider: TimelineProvider {
    func placeholder(in context: Context) -> CalEntry {
        CalEntry(date: .now, week: CalWeek(today: "2027-01-04", days: [
            CalDay(day: "2027-01-04", items: [CalItem(id: "a", kind: "event", title: "Swimming lessons", all_day: false, start_time: "16:30", color: "green", place: "Pool")]),
            CalDay(day: "2027-01-05", items: [CalItem(id: "b", kind: "birthday", title: "Emma turns 10", all_day: true, start_time: nil, color: nil, place: nil)]),
        ]), problem: nil)
    }

    func getSnapshot(in context: Context, completion: @escaping (CalEntry) -> Void) {
        if context.isPreview { completion(placeholder(in: context)); return }
        Task { completion(await load()) }
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<CalEntry>) -> Void) {
        Task {
            let entry = await load()
            // Look again in 30 minutes; the list drops events as they start.
            completion(Timeline(entries: [entry], policy: .after(Date().addingTimeInterval(30 * 60))))
        }
    }

    private func load() async -> CalEntry {
        guard let link = Keychain.load() else { return CalEntry(date: .now, week: nil, problem: "Open Dogear once to show your calendar here.") }
        do {
            return CalEntry(date: .now, week: try await APIClient(link: link).calendarWeek(), problem: nil)
        } catch {
            return CalEntry(date: .now, week: nil, problem: "Couldn't reach Dogear.")
        }
    }
}

struct CalWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: CalEntry

    private var limit: Int {
        switch family {
        case .systemMedium: return 4
        case .systemLarge: return 10
        default: return 1
        }
    }

    var body: some View {
        Group {
            switch family {
            case .accessoryInline:
                if let n = entry.next { Text(inline(n)) } else { Text("Nothing this week") }
            case .accessoryRectangular:
                VStack(alignment: .leading, spacing: 1) {
                    if let n = entry.next {
                        Text(CalWords.dayLabel(n.day, today: entry.week?.today ?? "") + (CalWords.time(n.item).map { ", \($0)" } ?? "")).font(.caption).widgetAccentable()
                        Text(CalWords.icon(n.item) + n.item.title).font(.headline).lineLimit(2)
                    } else {
                        Text("Calendar").font(.headline).widgetAccentable()
                        Text(entry.problem ?? "Nothing this week").font(.caption).lineLimit(2)
                    }
                }
            case .systemSmall:
                small
            default:
                list
            }
        }
        .widgetURL(URL(string: "dogear://calendar"))
        .containerBackground(.fill.tertiary, for: .widget)
    }

    private func inline(_ n: CalLine) -> String {
        let when = CalWords.time(n.item) ?? CalWords.dayLabel(n.day, today: entry.week?.today ?? "")
        return "\(when) \(n.item.title)"
    }

    private var small: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Next").font(.caption).foregroundStyle(.secondary)
            if let n = entry.next {
                Text(CalWords.dayLabel(n.day, today: entry.week?.today ?? "")).font(.caption.bold()).foregroundStyle(CalWords.color(n.item))
                Text(CalWords.icon(n.item) + n.item.title).font(.headline).lineLimit(3)
                if let t = CalWords.time(n.item) { Text(t).font(.subheadline) }
                if let p = n.item.place, !p.isEmpty { Text(p).font(.caption).foregroundStyle(.secondary).lineLimit(1) }
            } else {
                Spacer()
                Text(entry.problem ?? "Nothing this week").font(.footnote).foregroundStyle(.secondary)
            }
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var list: some View {
        VStack(alignment: .leading, spacing: 5) {
            Text("This week").font(.headline)
            let lines = entry.lines
            if entry.week == nil {
                Spacer()
                Text(entry.problem ?? "").font(.footnote).foregroundStyle(.secondary)
                Spacer()
            } else if lines.isEmpty {
                Spacer()
                Label("Nothing on this week", systemImage: "calendar").font(.subheadline).foregroundStyle(.secondary)
                Spacer()
            } else {
                ForEach(lines.prefix(limit)) { l in row(l) }
                if lines.count > limit { Text("+ \(lines.count - limit) more").font(.caption).foregroundStyle(.secondary) }
                Spacer(minLength: 0)
            }
        }
    }

    private func row(_ l: CalLine) -> some View {
        HStack(alignment: .top, spacing: 8) {
            Text(CalWords.dayLabel(l.day, today: entry.week?.today ?? "")).font(.caption).foregroundStyle(.secondary).frame(width: 74, alignment: .leading)
            RoundedRectangle(cornerRadius: 2).fill(CalWords.color(l.item)).frame(width: 3)
            VStack(alignment: .leading, spacing: 0) {
                Text(CalWords.icon(l.item) + l.item.title).font(.subheadline).lineLimit(1)
                let sub = [CalWords.time(l.item), l.item.place].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · ")
                if !sub.isEmpty { Text(sub).font(.caption2).foregroundStyle(.secondary).lineLimit(1) }
            }
        }
        .fixedSize(horizontal: false, vertical: true)
    }
}

struct CalendarWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "DogearCalendar", provider: CalProvider()) { entry in
            CalWidgetView(entry: entry)
        }
        .configurationDisplayName("Calendar")
        .description("What's next in your family calendar, and the rest of the week.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryRectangular, .accessoryInline])
    }
}

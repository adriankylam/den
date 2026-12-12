import SwiftUI

/// The first screen: whose birthday or anniversary is coming up.
struct BirthdaysView: View {
    @EnvironmentObject private var session: Session
    @EnvironmentObject private var store: TreeStore
    var showInChart: (String) -> Void
    @State private var path: [Route] = []
    @State private var show = Show.family
    @State private var remind = Reminders.isOn
    @State private var remindProblem = false

    enum Show: String, CaseIterable { case family = "Birthdays", anniversaries = "Anniversaries", memory = "Remembering" }

    private var all: [Occasion] { Occasions.upcoming(store.cache) }

    private var shown: [Occasion] {
        switch show {
        case .family: return all.filter { $0.kind == .birthday }
        case .anniversaries: return all.filter { $0.kind == .anniversary }
        case .memory: return all.filter { $0.kind == .remembrance }
        }
    }

    /// Today, This week, then one section per month.
    private var sections: [(title: String, items: [Occasion])] {
        var out: [(title: String, items: [Occasion])] = []
        let today = shown.filter { $0.days == 0 }
        let week = shown.filter { (1...7).contains($0.days) }
        if !today.isEmpty { out.append(("Today", today)) }
        if !week.isEmpty { out.append(("This week", week)) }
        let f = DateFormatter()
        f.setLocalizedDateFormatFromTemplate("MMMM yyyy")
        var months: [String: [Occasion]] = [:]
        var order: [String] = []
        for o in shown where o.days > 7 {
            let k = f.string(from: o.date)
            if months[k] == nil { order.append(k) }
            months[k, default: []].append(o)
        }
        for k in order { out.append((k, months[k]!)) }
        return out
    }

    var body: some View {
        NavigationStack(path: $path) {
            List {
                Section {
                    Picker("Show", selection: $show) {
                        ForEach(Show.allCases, id: \.self) { Text($0.rawValue).tag($0) }
                    }
                    .pickerStyle(.segmented)
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets())
                }
                if let next = shown.first, next.days <= 7 {
                    Section { highlight(next) }
                }
                ForEach(sections, id: \.title) { sec in
                    Section(sec.title) {
                        ForEach(sec.items) { o in
                            NavigationLink(value: Route.person(o.people[0])) { row(o) }
                        }
                    }
                }
            }
            .listStyle(.insetGrouped)
            .overlay {
                if shown.isEmpty {
                    if store.cache.people.isEmpty { LoadingOrEmpty(empty: "") }
                    else { ContentUnavailableView(emptyText, systemImage: "calendar", description: Text("Only full dates (day and month) show here.")) }
                }
            }
            .navigationTitle(store.tree?.name ?? "Birthdays")
            .refreshable { await store.refresh(session: session) }
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        Task {
                            if remind { Reminders.turnOff(); remind = false }
                            else { remind = await Reminders.turnOn(store.cache); remindProblem = !remind }
                        }
                    } label: { Image(systemName: remind ? "bell.fill" : "bell") }
                    .accessibilityLabel(remind ? "Reminders on" : "Remind me")
                }
            }
            .alert("Reminders are off", isPresented: $remindProblem) {
                Button("Open Settings") { if let u = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(u) } }
                Button("OK", role: .cancel) {}
            } message: { Text("Allow notifications for Pedigree in Settings to get a reminder on each birthday and anniversary.") }
            .navigationDestination(for: Route.self) { RouteDestination(route: $0, showInChart: showInChart) }
        }
    }

    private var emptyText: String {
        switch show {
        case .family: return "No birthdays coming up"
        case .anniversaries: return "No anniversaries coming up"
        case .memory: return "Nothing to remember this year"
        }
    }

    private func names(_ o: Occasion) -> String {
        o.people.compactMap { store.person($0)?.fullName }.joined(separator: " & ")
    }

    private func row(_ o: Occasion) -> some View {
        HStack(spacing: 12) {
            dayBadge(o)
            VStack(alignment: .leading, spacing: 2) {
                Text(names(o)).lineLimit(2)
                Text(o.what).font(.caption).foregroundStyle(.secondary)
            }
            Spacer(minLength: 4)
            Text(Occasions.when(o))
                .font(.caption.weight(o.days == 0 ? .semibold : .regular))
                .foregroundStyle(o.days == 0 ? Color.accentColor : .secondary)
                .multilineTextAlignment(.trailing)
        }
        .padding(.vertical, 2)
    }

    /// A small calendar leaf: month and day.
    private func dayBadge(_ o: Occasion) -> some View {
        let c = Calendar.current.dateComponents([.month, .day], from: o.date)
        let f = DateFormatter()
        f.setLocalizedDateFormatFromTemplate("MMM")
        return VStack(spacing: 0) {
            Text(f.string(from: o.date).uppercased())
                .font(.system(size: 9, weight: .bold))
                .frame(maxWidth: .infinity)
                .padding(.vertical, 2)
                .background(o.days == 0 ? Color.accentColor : Color(.systemGray3))
                .foregroundStyle(.white)
            Text("\(c.day ?? 0)")
                .font(.system(size: 17, weight: .semibold, design: .rounded))
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .frame(width: 40, height: 42)
        .background(Color(.secondarySystemGroupedBackground))
        .clipShape(RoundedRectangle(cornerRadius: 8))
        .overlay(RoundedRectangle(cornerRadius: 8).stroke(Color(.systemGray4), lineWidth: 0.5))
        .accessibilityHidden(true)
    }

    /// The next one, large, with a way into the chart.
    private func highlight(_ o: Occasion) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: -10) {
                ForEach(o.people, id: \.self) { Avatar(person: store.person($0), size: 56).overlay(Circle().stroke(Color(.systemBackground), lineWidth: 3)) }
            }
            VStack(alignment: .leading, spacing: 4) {
                Text(Occasions.when(o).uppercased()).font(.caption.weight(.bold)).foregroundStyle(Color.accentColor)
                Text(names(o)).font(.title3.weight(.semibold))
                Text(o.what).foregroundStyle(.secondary)
            }
            HStack {
                Button { path.append(.person(o.people[0])) } label: { Label("Details", systemImage: "person.text.rectangle") }
                    .buttonStyle(.bordered)
                Button { showInChart(o.people[0]) } label: { Label("Family", systemImage: "tree") }
                    .buttonStyle(.bordered)
            }
        }
        .padding(.vertical, 6)
    }
}

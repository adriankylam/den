import SwiftUI

/// Where a tap can lead: a person (native), or a page of the full web app.
enum Route: Hashable {
    case person(String)
    case web(String)        // a web route without "#/", e.g. "t/<tree>/x/I1"
}

/// The app after linking: Birthdays first, then Charts, People and More.
struct MainView: View {
    @EnvironmentObject private var session: Session
    @StateObject private var store = TreeStore()
    @State private var tab = Tab.birthdays
    @State private var chartFocus: String?

    enum Tab { case birthdays, charts, people, more }

    var body: some View {
        TabView(selection: $tab) {
            BirthdaysView(showInChart: showInChart)
                .tabItem { Label("Birthdays", systemImage: "gift") }.tag(Tab.birthdays)
            ChartsView(focus: $chartFocus)
                .tabItem { Label("Charts", systemImage: "tree") }.tag(Tab.charts)
            PeopleView(showInChart: showInChart)
                .tabItem { Label("People", systemImage: "person.2") }.tag(Tab.people)
            MoreView()
                .tabItem { Label("More", systemImage: "ellipsis.circle") }.tag(Tab.more)
        }
        .environmentObject(store)
        .task { await store.refresh(session: session) }
        .onChange(of: store.treeId) { _, _ in chartFocus = nil; Task { await store.loadTree(session: session) } }
        .onChange(of: session.openRoute) { _, route in
            // A link from a notification: open it in the full app (More tab).
            if route != nil { tab = .more }
        }
    }

    private func showInChart(_ x: String) {
        chartFocus = x
        tab = .charts
    }
}

/// Builds the screen for a Route, inside any tab's NavigationStack.
struct RouteDestination: View {
    let route: Route
    var showInChart: ((String) -> Void)?

    var body: some View {
        switch route {
        case .person(let x):
            PersonView(x: x, showInChart: showInChart)
        case .web(let r):
            WebScreen(route: "#/\(r)")
                .ignoresSafeArea(edges: .bottom)
                .navigationBarTitleDisplayMode(.inline)
        }
    }
}

// MARK: - Small shared pieces

extension PersonSummary {
    var tint: Color {
        switch sex {
        case "M": return Color(red: 0.42, green: 0.60, blue: 0.93)
        case "F": return Color(red: 0.90, green: 0.47, blue: 0.62)
        default: return Color(.systemGray)
        }
    }
}

/// A round badge with the person's initials, tinted by sex.
struct Avatar: View {
    let person: PersonSummary?
    var size: CGFloat = 40

    var body: some View {
        let p = person
        ZStack {
            Circle().fill((p?.tint ?? Color(.systemGray)).opacity(0.18))
            Text(p?.initials ?? "?")
                .font(.system(size: size * 0.38, weight: .semibold, design: .rounded))
                .foregroundStyle(p?.tint ?? Color(.systemGray))
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

/// Name and life span on one row.
struct PersonRow: View {
    let person: PersonSummary
    var note: String?

    var body: some View {
        HStack(spacing: 12) {
            Avatar(person: person, size: 36)
            VStack(alignment: .leading, spacing: 2) {
                Text(person.fullName)
                let sub = [note, person.lifespan.isEmpty ? nil : person.lifespan].compactMap { $0 }.joined(separator: " · ")
                if !sub.isEmpty { Text(sub).font(.caption).foregroundStyle(.secondary) }
            }
        }
    }
}

/// Shown while the first copy of the tree loads, or when there's nothing to show.
struct LoadingOrEmpty: View {
    @EnvironmentObject private var store: TreeStore
    var empty: String

    var body: some View {
        if store.me != nil && store.tree == nil {
            ContentUnavailableView("No family tree yet", systemImage: "tree", description: Text("Ask the tree's manager to add you."))
        } else if store.cache.people.isEmpty {
            if let p = store.problem {
                ContentUnavailableView("Can't reach Pedigree", systemImage: "wifi.exclamationmark", description: Text(p))
            } else {
                ProgressView("Loading the family tree…")
            }
        } else {
            ContentUnavailableView(empty, systemImage: "magnifyingglass")
        }
    }
}

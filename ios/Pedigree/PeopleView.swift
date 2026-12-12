import SwiftUI

/// Everyone in the tree, by surname, with search.
struct PeopleView: View {
    @EnvironmentObject private var session: Session
    @EnvironmentObject private var store: TreeStore
    var showInChart: (String) -> Void
    @State private var path: [Route] = []
    @State private var query = ""

    struct SurnameGroup: Identifiable { let id: String; let people: [PersonSummary] }

    private var groups: [SurnameGroup] {
        let found = PeopleSearch.find(query, in: store.cache)
        let g = Dictionary(grouping: found) { $0.surname.isEmpty ? "No surname" : $0.surname }
        return g.keys.sorted { $0.localizedCaseInsensitiveCompare($1) == .orderedAscending }.map { SurnameGroup(id: $0, people: g[$0]!) }
    }

    var body: some View {
        NavigationStack(path: $path) {
            List {
                if query.isEmpty, let me = store.tree?.person, let p = store.person(me) {
                    Section { NavigationLink(value: Route.person(me)) { PersonRow(person: p, note: "You") } }
                }
                ForEach(groups) { group in
                    Section(group.id) {
                        ForEach(group.people) { p in NavigationLink(value: Route.person(p.id)) { PersonRow(person: p) } }
                    }
                }
            }
            .listStyle(.insetGrouped)
            .overlay { if groups.isEmpty { LoadingOrEmpty(empty: "No one found") } }
            .navigationTitle("People")
            .searchable(text: $query, prompt: "Name or year")
            .refreshable { await store.refresh(session: session) }
            .navigationDestination(for: Route.self) { route in RouteDestination(route: route, showInChart: showInChart) }
        }
    }
}

/// The tree switcher, the full web app, and unlinking.
struct MoreView: View {
    @EnvironmentObject private var session: Session
    @EnvironmentObject private var store: TreeStore
    @State private var path: [Route] = []
    @State private var confirmUnlink = false

    var body: some View {
        NavigationStack(path: $path) {
            List {
                if let trees = store.me?.trees, trees.count > 1 {
                    Section("Family tree") {
                        Picker("Tree", selection: Binding(get: { store.treeId }, set: { store.treeId = $0 })) {
                            ForEach(trees) { Text($0.name).tag($0.id) }
                        }
                    }
                }
                if let t = store.tree {
                    Section {
                        NavigationLink(value: Route.web("t/\(t.id)")) { Label("Open the full app", systemImage: "rectangle.stack") }
                        NavigationLink(value: Route.web("t/\(t.id)/calendar")) { Label("Calendar", systemImage: "calendar") }
                        NavigationLink(value: Route.web("t/\(t.id)/charts")) { Label("All charts", systemImage: "chart.bar.doc.horizontal") }
                        NavigationLink(value: Route.web("notifications")) {
                            Label(store.me.map { $0.unread > 0 ? "Notifications (\($0.unread))" : "Notifications" } ?? "Notifications", systemImage: "bell")
                        }
                        NavigationLink(value: Route.web("account")) { Label("My account", systemImage: "person.crop.circle") }
                    } footer: {
                        Text("Editing, photos, sources, reports and settings are in the full app.")
                    }
                }
                Section {
                    if let me = store.me { LabeledContent("Signed in as", value: me.name.isEmpty ? me.email : me.name) }
                    if let p = store.problem { Label(p, systemImage: "wifi.exclamationmark").foregroundStyle(.secondary) }
                    Button("Unlink this iPhone", role: .destructive) { confirmUnlink = true }
                }
            }
            .listStyle(.insetGrouped)
            .navigationTitle("More")
            .navigationDestination(for: Route.self) { route in RouteDestination(route: route) }
            .confirmationDialog("Unlink this iPhone?", isPresented: $confirmUnlink, titleVisibility: .visible) {
                Button("Unlink", role: .destructive) { session.signOut() }
            } message: {
                Text("The family tree stays on the server. To link again, make a new code in My account on the web. To stop the old key working, remove this iPhone there too.")
            }
        }
        .onChange(of: session.openRoute) { _, route in
            if let route { path = [.web(route.hasPrefix("#/") ? String(route.dropFirst(2)) : route)]; session.openRoute = nil }
        }
    }
}

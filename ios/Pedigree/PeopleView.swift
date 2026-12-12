import SwiftUI

/// The native screen: everyone in the chosen tree, searchable, by surname. Opening a person
/// shows their page in the web app (facts, family, charts, editing, comments).
struct PeopleView: View {
    @EnvironmentObject private var session: Session
    @AppStorage("tree") private var treeId = ""
    @State private var me: Me?
    @State private var cache = PeopleCache(tree: "")
    @State private var path: [String] = []
    @State private var query = ""
    @State private var problem: String?
    @State private var confirmUnlink = false

    private var tree: Me.TreeInfo? { me?.trees.first { $0.id == treeId } ?? me?.trees.first }

    private var people: [PersonSummary] {
        let all = cache.people.values.filter { !$0.isPrivate }
        let q = query.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil)
            .split(separator: " ").map(String.init)
        let hits = q.isEmpty ? Array(all) : all.filter { p in q.allSatisfy { p.searchText.contains($0) } }
        return hits.sorted { $0.sortKey < $1.sortKey }
    }

    struct SurnameGroup: Identifiable { let id: String; let people: [PersonSummary] }

    private var bySurname: [SurnameGroup] {
        let groups = Dictionary(grouping: people) { $0.surname.isEmpty ? "No surname" : $0.surname }
        return groups.keys.sorted { $0.localizedCaseInsensitiveCompare($1) == .orderedAscending }.map { SurnameGroup(id: $0, people: groups[$0]!) }
    }

    var body: some View {
        NavigationStack(path: $path) {
            List {
                if let tree {
                    if query.isEmpty {
                        Section {
                            if let x = tree.person ?? tree.home, let p = cache.people[x] {
                                NavigationLink(value: "t/\(tree.id)/x/\(x)") { row(p, note: tree.person == x ? "You" : "Starting person") }
                            }
                            NavigationLink(value: "t/\(tree.id)") { Label("Home", systemImage: "house") }
                            NavigationLink(value: "t/\(tree.id)/calendar") { Label("Birthdays and anniversaries", systemImage: "gift") }
                            if let x = tree.person ?? tree.home {
                                NavigationLink(value: "t/\(tree.id)/chart/tree/\(x)") { Label("Family tree chart", systemImage: "point.3.connected.trianglepath.dotted") }
                            }
                            NavigationLink(value: "notifications") {
                                Label(me.map { $0.unread > 0 ? "Notifications (\($0.unread))" : "Notifications" } ?? "Notifications", systemImage: "bell")
                            }
                        }
                    }
                    ForEach(bySurname) { group in
                        Section(group.id) {
                            ForEach(group.people) { p in NavigationLink(value: "t/\(tree.id)/x/\(p.id)") { row(p) } }
                        }
                    }
                    if cache.people.isEmpty {
                        Text(problem == nil ? "Loading…" : "No one here yet").foregroundStyle(.secondary)
                    } else if people.isEmpty {
                        Text("No one found").foregroundStyle(.secondary)
                    }
                } else if me != nil {
                    Text("You haven't been added to a family tree yet.").foregroundStyle(.secondary)
                }
                if let problem {
                    Section { Label(problem, systemImage: "wifi.exclamationmark").foregroundStyle(.secondary) }
                }
            }
            .listStyle(.insetGrouped)
            .navigationTitle(tree?.name ?? "Pedigree")
            .searchable(text: $query, prompt: "Find a person")
            .refreshable { await refresh() }
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Menu {
                        if let trees = me?.trees, trees.count > 1 {
                            Picker("Tree", selection: $treeId) {
                                ForEach(trees) { Text($0.name).tag($0.id) }
                            }
                        }
                        Button { path.append(tree.map { "t/\($0.id)" } ?? "") } label: { Label("Open the full app", systemImage: "rectangle.stack") }
                        Divider()
                        Button("Unlink this iPhone", role: .destructive) { confirmUnlink = true }
                    } label: { Image(systemName: "ellipsis.circle") }
                    .accessibilityLabel("More")
                }
            }
            .navigationDestination(for: String.self) { route in
                WebScreen(route: route.isEmpty ? nil : "#/\(route)")
                    .ignoresSafeArea(edges: .bottom)
                    .navigationBarTitleDisplayMode(.inline)
            }
            .confirmationDialog("Unlink this iPhone?", isPresented: $confirmUnlink, titleVisibility: .visible) {
                Button("Unlink", role: .destructive) { session.signOut() }
            } message: {
                Text("The family tree stays on the server. To link again, make a new code in My account on the web. To stop the old key working, remove this iPhone there too.")
            }
        }
        .task { await refresh() }
        .onChange(of: treeId) { _, _ in Task { await loadTree() } }
        .onChange(of: session.openRoute) { _, route in
            if let route { path = [route.hasPrefix("#/") ? String(route.dropFirst(2)) : route]; session.openRoute = nil }
        }
    }

    private func row(_ p: PersonSummary, note: String? = nil) -> some View {
        HStack(spacing: 10) {
            Circle()
                .fill(p.sex == "M" ? Color(red: 0.61, green: 0.75, blue: 0.96) : p.sex == "F" ? Color(red: 0.95, green: 0.71, blue: 0.78) : Color(.systemGray4))
                .frame(width: 10, height: 10)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(p.fullName)
                if !p.lifespan.isEmpty || note != nil {
                    Text([note, p.lifespan.isEmpty ? nil : p.lifespan].compactMap { $0 }.joined(separator: " · "))
                        .font(.caption).foregroundStyle(.secondary)
                }
            }
        }
    }

    private func refresh() async {
        guard let link = session.link else { return }
        do {
            me = try await APIClient(link: link).me()
            if treeId.isEmpty || !(me?.trees.contains { $0.id == treeId } ?? false) { treeId = me?.trees.first?.id ?? "" }
            problem = nil
            await loadTree()
        } catch let err as APIError where err.code == "device_signin" {
            session.signOut(reason: err.errorDescription)
        } catch {
            problem = error.localizedDescription
        }
    }

    private func loadTree() async {
        guard let link = session.link, let tree else { return }
        if cache.tree != tree.id { cache = PeopleCache.load(tree.id) }
        var next = cache
        do {
            try await next.refresh(with: APIClient(link: link))
            if next.tree == tree.id { cache = next }
            problem = nil
        } catch {
            problem = error.localizedDescription
        }
    }
}

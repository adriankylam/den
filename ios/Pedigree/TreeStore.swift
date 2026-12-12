import SwiftUI

/// The chosen tree's people and families, shared by every tab. Loads the copy kept on the
/// phone at once, then fetches what changed.
@MainActor
final class TreeStore: ObservableObject {
    @Published var me: Me?
    @Published var cache = PeopleCache(tree: "")
    @Published var problem: String?
    @Published var loading = false
    var treeId: String {
        get { UserDefaults.standard.string(forKey: "tree") ?? "" }
        set { objectWillChange.send(); UserDefaults.standard.set(newValue, forKey: "tree") }
    }

    var tree: Me.TreeInfo? { me?.trees.first { $0.id == treeId } ?? me?.trees.first }

    /// Who the charts start from: you, else the tree's home person, else the oldest person.
    var startPerson: String? {
        if let t = tree {
            if let x = t.person, cache.people[x] != nil { return x }
            if let x = t.home, cache.people[x] != nil { return x }
        }
        return cache.people.values.filter { !$0.isPrivate }.sorted { ($0.birth?.y ?? Int.max, $0.id) < ($1.birth?.y ?? Int.max, $1.id) }.first?.id
    }

    func person(_ x: String?) -> PersonSummary? { x.flatMap { cache.people[$0] } }

    func refresh(session: Session) async {
        guard let link = session.link else { return }
        loading = true
        defer { loading = false }
        do {
            me = try await APIClient(link: link).me()
            if treeId.isEmpty || !(me?.trees.contains { $0.id == treeId } ?? false) { treeId = me?.trees.first?.id ?? "" }
            problem = nil
            await loadTree(session: session)
        } catch let err as APIError where err.code == "device_signin" {
            session.signOut(reason: err.errorDescription)
        } catch {
            // Offline: show the copy kept on the phone.
            if cache.people.isEmpty, !treeId.isEmpty { cache = PeopleCache.load(treeId) }
            problem = error.localizedDescription
        }
    }

    func loadTree(session: Session) async {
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
        Reminders.reschedule(cache)
    }
}

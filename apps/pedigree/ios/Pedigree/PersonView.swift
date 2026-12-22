import SwiftUI

/// One person: when and where they were born and died, and their close family.
/// Sources, notes, photos and editing are in the full page (the web app).
struct PersonView: View {
    @EnvironmentObject private var store: TreeStore
    let x: String
    var showInChart: ((String) -> Void)?

    var body: some View {
        let c = store.cache
        if let p = store.person(x), !p.isPrivate {
            let parents = c.parents(of: x)
            let unions = c.unions(of: x)
            let siblings = c.siblings(of: x)
            List {
                Section {
                    HStack(spacing: 14) {
                        Avatar(person: p, size: 64)
                        VStack(alignment: .leading, spacing: 4) {
                            Text(p.fullName).font(.title2.weight(.semibold))
                            if !p.lifespan.isEmpty { Text(p.lifespan).foregroundStyle(.secondary) }
                            if let next = Occasions.upcoming(c).first(where: { $0.people.contains(x) && $0.kind != .remembrance }), next.days <= 31 {
                                Label("\(next.what), \(Occasions.when(next).lowercased())", systemImage: next.kind == .birthday ? "gift" : "heart")
                                    .font(.caption.weight(.medium)).foregroundStyle(Color.accentColor)
                            }
                        }
                    }
                    .padding(.vertical, 4)
                    HStack {
                        if let showInChart {
                            Button { showInChart(x) } label: { Label("Family chart", systemImage: "tree") }
                                .buttonStyle(.borderedProminent)
                        }
                        if let t = store.tree {
                            NavigationLink(value: Route.web("t/\(t.id)/x/\(x)")) {
                                Label("Full page", systemImage: "doc.text")
                            }
                            .buttonStyle(.bordered)
                        }
                    }
                }
                Section("Life") {
                    fact("Born", p.birth, p.birthPlace)
                    if p.dead || p.death != nil { fact("Died", p.death, p.deathPlace) }
                    if p.isLiving(), let y = p.birth?.y, p.birth?.approx == false {
                        let age = ageNow(p.birth!)
                        LabeledContent("Age", value: age.map(String.init) ?? "\(Calendar.current.component(.year, from: Date()) - y)")
                    }
                }
                if parents.father != nil || parents.mother != nil {
                    Section("Parents") {
                        link(parents.father)
                        link(parents.mother)
                    }
                }
                ForEach(unions, id: \.family) { u in
                    Section(unionTitle(u)) {
                        link(u.partner)
                        ForEach(u.children, id: \.self) { link($0, note: childWord($0)) }
                    }
                }
                if !siblings.isEmpty {
                    Section("Brothers and sisters") { ForEach(siblings, id: \.self) { link($0) } }
                }
            }
            .listStyle(.insetGrouped)
            .navigationTitle(p.given.split(separator: " ").first.map(String.init) ?? p.fullName)
            .navigationBarTitleDisplayMode(.inline)
        } else {
            ContentUnavailableView("Private", systemImage: "lock", description: Text("You can't see this person's details."))
        }
    }

    @ViewBuilder private func fact(_ label: String, _ d: GDate?, _ place: String?) -> some View {
        if d != nil || place != nil {
            VStack(alignment: .leading, spacing: 2) {
                Text(label).font(.caption).foregroundStyle(.secondary)
                Text(d?.text ?? "Date not known")
                if let place { Text(place).font(.subheadline).foregroundStyle(.secondary) }
            }
        }
    }

    @ViewBuilder private func link(_ y: String?, note: String? = nil) -> some View {
        if let y, let p = store.person(y) {
            if p.isPrivate {
                PersonRow(person: p)
            } else {
                NavigationLink(value: Route.person(y)) { PersonRow(person: p, note: note) }
            }
        }
    }

    private func unionTitle(_ u: Union) -> String {
        guard let f = store.cache.families[u.family] else { return "Family" }
        let word = f.marriage != nil || f.divorced ? "Married" : "Partner"
        if let m = f.marriage { return "\(word) \(m.text)" }
        return u.partner == nil ? "Children" : word
    }

    private func childWord(_ y: String) -> String {
        switch store.person(y)?.sex { case "M": return "Son"; case "F": return "Daughter"; default: return "Child" }
    }

    private func ageNow(_ b: GDate) -> Int? {
        guard let y = b.y, let m = b.m, let d = b.d,
              let born = Calendar.current.date(from: DateComponents(year: y, month: m, day: d)) else { return nil }
        return Calendar.current.dateComponents([.year], from: born, to: Date()).year
    }
}

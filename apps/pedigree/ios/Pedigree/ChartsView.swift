import SwiftUI

/// Family, ancestors and descendants of one person. Tap anyone to move the chart to them.
struct ChartsView: View {
    @EnvironmentObject private var session: Session
    @EnvironmentObject private var store: TreeStore
    @Binding var focus: String?
    @State private var path: [Route] = []
    @State private var mode = Mode.family
    @State private var generations = 4
    @State private var picking = false
    @State private var history: [String] = []

    enum Mode: String, CaseIterable { case family = "Family", ancestors = "Ancestors", descendants = "Descendants" }

    private var x: String? { focus ?? store.startPerson }

    var body: some View {
        NavigationStack(path: $path) {
            Group {
                if let x, let p = store.person(x) {
                    VStack(spacing: 0) {
                        Picker("Chart", selection: $mode) {
                            ForEach(Mode.allCases, id: \.self) { Text($0.rawValue).tag($0) }
                        }
                        .pickerStyle(.segmented)
                        .padding(.horizontal)
                        .padding(.vertical, 8)
                        switch mode {
                        case .family: FamilyChart(x: x, go: go, open: open)
                        case .ancestors: AncestorsChart(x: x, generations: generations, go: go)
                        case .descendants: DescendantsList(x: x, go: go)
                        }
                    }
                    .navigationTitle(p.fullName)
                } else {
                    LoadingOrEmpty(empty: "No one to show")
                }
            }
            .background(Color(.systemGroupedBackground))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    if !history.isEmpty {
                        Button { focus = history.removeLast() } label: { Image(systemName: "arrow.uturn.backward") }
                            .accessibilityLabel("Back to the last person")
                    }
                }
                ToolbarItemGroup(placement: .topBarTrailing) {
                    Button { picking = true } label: { Image(systemName: "magnifyingglass") }
                        .accessibilityLabel("Find a person")
                    Menu {
                        if let s = store.startPerson, s != x {
                            Button { go(s) } label: { Label(store.tree?.person == s ? "Back to me" : "Back to the start", systemImage: "house") }
                        }
                        if let x { Button { open(x) } label: { Label("Details", systemImage: "person.text.rectangle") } }
                        if mode == .ancestors {
                            Picker("Generations", selection: $generations) {
                                ForEach([3, 4, 5], id: \.self) { Text("\($0) generations").tag($0) }
                            }
                        }
                        if let t = store.tree, let x {
                            Button { path.append(.web("t/\(t.id)/chart/tree/\(x)")) } label: { Label("All charts (full app)", systemImage: "chart.bar.doc.horizontal") }
                        }
                    } label: { Image(systemName: "ellipsis.circle") }
                }
            }
            .sheet(isPresented: $picking) {
                PersonPicker { picked in picking = false; if let picked { go(picked) } }
            }
            .navigationDestination(for: Route.self) { route in RouteDestination(route: route, showInChart: { y in go(y); path = [] }) }
        }
    }

    private func go(_ y: String) {
        guard y != x, store.person(y).map({ !$0.isPrivate }) ?? false else { return }
        if let x { history.append(x); if history.count > 30 { history.removeFirst() } }
        withAnimation(.snappy) { focus = y }
    }

    private func open(_ y: String) { path.append(.person(y)) }
}

// MARK: - Family: parents above, the person and partners in the middle, children below

struct FamilyChart: View {
    @EnvironmentObject private var store: TreeStore
    let x: String
    var go: (String) -> Void
    var open: (String) -> Void

    var body: some View {
        let c = store.cache
        let parents = c.parents(of: x)
        let unions = c.unions(of: x)
        let siblings = c.siblings(of: x)
        ScrollView {
            VStack(spacing: 14) {
                group("Parents") {
                    HStack(spacing: 10) {
                        slot(parents.father, empty: "Father")
                        slot(parents.mother, empty: "Mother")
                    }
                }
                Image(systemName: "arrow.down").foregroundStyle(.tertiary).accessibilityHidden(true)
                ChartCard(person: store.person(x), big: true)
                    .onTapGesture { open(x) }
                    .accessibilityAddTraits(.isButton)
                    .accessibilityHint("Shows their details")
                ForEach(unions, id: \.family) { u in
                    VStack(spacing: 10) {
                        HStack(spacing: 6) {
                            Image(systemName: "heart.fill").font(.caption).foregroundStyle(.pink.opacity(0.7))
                            Text(marriageLine(u.family)).font(.caption).foregroundStyle(.secondary)
                        }
                        slot(u.partner, empty: "Partner not recorded")
                        if !u.children.isEmpty {
                            group(u.children.count == 1 ? "Child" : "Children (\(u.children.count))") {
                                LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
                                    ForEach(u.children, id: \.self) { slot($0, empty: "") }
                                }
                            }
                        }
                    }
                    .padding(12)
                    .background(Color(.secondarySystemGroupedBackground).opacity(0.6))
                    .clipShape(RoundedRectangle(cornerRadius: 16))
                }
                if !siblings.isEmpty {
                    group("Brothers and sisters") {
                        LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
                            ForEach(siblings, id: \.self) { slot($0, empty: "") }
                        }
                    }
                }
                Text("Tap someone to move to them. Tap the middle card for details.")
                    .font(.caption).foregroundStyle(.tertiary).padding(.top, 4)
            }
            .padding()
            .animation(.snappy, value: x)
        }
    }

    private func marriageLine(_ f: String) -> String {
        guard let fam = store.cache.families[f] else { return "Partner" }
        var bits: [String] = []
        if let m = fam.marriage { bits.append("Married \(m.text)") }
        if let pl = fam.marriagePlace { bits.append(pl.components(separatedBy: ",").first ?? pl) }
        if fam.divorced { bits.append("divorced") }
        return bits.isEmpty ? "Partner" : bits.joined(separator: " · ")
    }

    private func group<C: View>(_ title: String, @ViewBuilder content: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title.uppercased()).font(.caption2.weight(.semibold)).foregroundStyle(.secondary)
            content()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder private func slot(_ y: String?, empty: String) -> some View {
        if let y, let p = store.person(y) {
            ChartCard(person: p)
                .onTapGesture { go(y) }
                .contextMenu {
                    Button { open(y) } label: { Label("Details", systemImage: "person.text.rectangle") }
                    Button { go(y) } label: { Label("Move the chart here", systemImage: "arrow.right.circle") }
                }
                .accessibilityAddTraits(.isButton)
        } else if !empty.isEmpty {
            Text(empty)
                .font(.subheadline).foregroundStyle(.tertiary)
                .frame(maxWidth: .infinity, minHeight: 56)
                .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(style: StrokeStyle(lineWidth: 1, dash: [4])).foregroundStyle(.quaternary))
        }
    }
}

/// One person in a chart: initials, name, years.
struct ChartCard: View {
    let person: PersonSummary?
    var big = false
    var width: CGFloat? = nil

    var body: some View {
        HStack(spacing: 10) {
            Avatar(person: person, size: big ? 52 : 34)
            VStack(alignment: .leading, spacing: 2) {
                Text(person?.fullName ?? "Unknown")
                    .font(big ? .title3.weight(.semibold) : .subheadline.weight(.medium))
                    .lineLimit(2)
                    .minimumScaleFactor(0.85)
                if let ls = person?.lifespan, !ls.isEmpty {
                    Text(ls).font(.caption).foregroundStyle(.secondary)
                }
                if big, let pl = person?.birthPlace {
                    Text(pl).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                }
            }
            Spacer(minLength: 0)
        }
        .padding(big ? 14 : 10)
        .frame(maxWidth: width ?? .infinity, minHeight: big ? 80 : 56, alignment: .leading)
        .background(Color(.secondarySystemGroupedBackground))
        .overlay(alignment: .leading) {
            Rectangle().fill(person?.tint ?? Color(.systemGray3)).frame(width: 4)
        }
        .clipShape(RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: big ? 14 : 12).stroke(big ? Color.accentColor : .clear, lineWidth: 2))
        .shadow(color: .black.opacity(0.05), radius: 2, y: 1)
        .contentShape(Rectangle())
    }
}

// MARK: - Ancestors: the person on the left, parents to the right, and so on

struct AncestorsChart: View {
    @EnvironmentObject private var store: TreeStore
    let x: String
    let generations: Int
    var go: (String) -> Void

    private let cardW: CGFloat = 168
    private let cardH: CGFloat = 56
    private let gap: CGFloat = 28

    var body: some View {
        let slots = ancestorSlots()
        let rows = 1 << (generations - 1)
        let rowH = cardH + 10
        let height = CGFloat(rows) * rowH
        let width = CGFloat(generations) * (cardW + gap)
        ScrollView([.horizontal, .vertical]) {
            ZStack(alignment: .topLeading) {
                Path { path in
                    for g in 0..<(generations - 1) {
                        for i in 0..<(1 << g) where slots[g][i] != nil {
                            let from = point(g, i, height: height, right: true)
                            for k in 0...1 where slots[g + 1][i * 2 + k] != nil {
                                let to = point(g + 1, i * 2 + k, height: height, right: false)
                                let midX = (from.x + to.x) / 2
                                path.move(to: from)
                                path.addLine(to: CGPoint(x: midX, y: from.y))
                                path.addLine(to: CGPoint(x: midX, y: to.y))
                                path.addLine(to: to)
                            }
                        }
                    }
                }
                .stroke(Color(.systemGray3), lineWidth: 1.5)
                ForEach(0..<generations, id: \.self) { g in
                    ForEach(0..<(1 << g), id: \.self) { i in
                        if let y = slots[g][i] {
                            ChartCard(person: store.person(y), width: cardW)
                                .frame(width: cardW, height: cardH)
                                .position(x: CGFloat(g) * (cardW + gap) + cardW / 2, y: centreY(g, i, height: height))
                                .onTapGesture { go(y) }
                                .accessibilityAddTraits(.isButton)
                        }
                    }
                }
            }
            .frame(width: width, height: height)
            .padding()
            .animation(.snappy, value: x)
        }
    }

    /// slots[g][i]: generation g (0 = the person), i-th of 2^g; a father at 2i, a mother at 2i+1.
    private func ancestorSlots() -> [[String?]] {
        var out: [[String?]] = [[x]]
        for g in 1..<generations {
            out.append(out[g - 1].flatMap { y -> [String?] in
                guard let y else { return [nil, nil] }
                let p = store.cache.parents(of: y)
                return [p.father, p.mother]
            })
        }
        return out
    }

    private func centreY(_ g: Int, _ i: Int, height: CGFloat) -> CGFloat {
        let h = height / CGFloat(1 << g)
        return h * (CGFloat(i) + 0.5)
    }

    private func point(_ g: Int, _ i: Int, height: CGFloat, right: Bool) -> CGPoint {
        CGPoint(x: CGFloat(g) * (cardW + gap) + (right ? cardW : 0), y: centreY(g, i, height: height))
    }
}

// MARK: - Descendants: an indented list, children under each partnership

struct DescendantsList: View {
    @EnvironmentObject private var store: TreeStore
    let x: String
    var go: (String) -> Void
    @State private var depthLimit = 4

    struct Line: Identifiable {
        let id: String
        let person: String
        let depth: Int
        let partnerOf: Bool   // a partner line ("& Mary")
    }

    var body: some View {
        let lines = build()
        List {
            ForEach(lines) { l in
                HStack(spacing: 8) {
                    if l.depth > 0 {
                        Rectangle().fill(Color(.systemGray4)).frame(width: 2).padding(.leading, CGFloat(l.depth - 1) * 16 + 10)
                    }
                    if l.partnerOf { Text("&").foregroundStyle(.secondary) }
                    if let p = store.person(l.person) {
                        PersonRow(person: p)
                            .opacity(l.partnerOf ? 0.75 : 1)
                    }
                }
                .contentShape(Rectangle())
                .onTapGesture { go(l.person) }
                .listRowInsets(EdgeInsets(top: 4, leading: 12, bottom: 4, trailing: 12))
            }
            if lines.count <= 1 {
                Text("No children recorded.").foregroundStyle(.secondary)
            }
            Section {
                Stepper("Show \(depthLimit) generations", value: $depthLimit, in: 2...8)
            }
        }
        .listStyle(.plain)
    }

    private func build() -> [Line] {
        var out: [Line] = []
        var seen = Set<String>()
        func walk(_ y: String, _ depth: Int) {
            guard !seen.contains(y) else { return }
            seen.insert(y)
            out.append(Line(id: "p\(out.count)-\(y)", person: y, depth: depth, partnerOf: false))
            guard depth + 1 < depthLimit else { return }
            for u in store.cache.unions(of: y) {
                if let partner = u.partner { out.append(Line(id: "s\(out.count)-\(partner)", person: partner, depth: depth, partnerOf: true)) }
                for c in u.children { walk(c, depth + 1) }
            }
        }
        walk(x, 0)
        return out
    }
}

// MARK: - Pick anyone in the tree

struct PersonPicker: View {
    @EnvironmentObject private var store: TreeStore
    var done: (String?) -> Void
    @State private var query = ""

    var body: some View {
        NavigationStack {
            List(PeopleSearch.find(query, in: store.cache).prefix(200)) { p in
                Button { done(p.id) } label: { PersonRow(person: p) }
                    .foregroundStyle(.primary)
            }
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Name or year")
            .navigationTitle("Find a person")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { done(nil) } } }
        }
    }
}

enum PeopleSearch {
    /// Everyone not private whose name or years contain every word typed (accents ignored),
    /// by surname then given names.
    static func find(_ query: String, in cache: PeopleCache) -> [PersonSummary] {
        let words = query.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil).split(separator: " ").map(String.init)
        return cache.people.values
            .filter { p in !p.isPrivate && (words.isEmpty || words.allSatisfy { w in p.searchText.contains(w) }) }
            .sorted { $0.sortKey < $1.sortKey }
    }
}

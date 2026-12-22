import SwiftUI

struct MainView: View {
    @EnvironmentObject private var model: Model

    var body: some View {
        TabView(selection: $model.tab) {
            Page("Schnauzer") { OverviewView(status: $0) }
                .tabItem { Label("Overview", systemImage: "gauge.with.dots.needle.33percent") }.tag(Model.Tab.overview)
            Page("Stacks") { StacksView(status: $0) }
                .tabItem { Label("Stacks", systemImage: "square.stack.3d.up") }.tag(Model.Tab.stacks)
            Page("Downloads") { DownloadsView(status: $0) }
                .tabItem { Label("Downloads", systemImage: "arrow.down.circle") }.tag(Model.Tab.downloads)
            Page("Activity") { ActivityView(status: $0) }
                .tabItem { Label("Activity", systemImage: "list.bullet") }.tag(Model.Tab.activity)
        }
        // Reports arrive every minute; look twice as often while the app is open.
        .task {
            while !Task.isCancelled {
                await model.refresh()
                try? await Task.sleep(for: .seconds(30))
            }
        }
    }
}

/// One tab: its title, pull to refresh, how old the figures are, and what to show without any.
struct Page<Content: View>: View {
    @EnvironmentObject private var model: Model
    @State private var settings = false
    private let title: String
    private let content: (Status) -> Content

    init(_ title: String, @ViewBuilder content: @escaping (Status) -> Content) {
        self.title = title
        self.content = content
    }

    var body: some View {
        NavigationStack(path: title == "Schnauzer" ? $model.path : .constant([])) {
            Group {
                if let status = model.status, status.report != nil {
                    List {
                        if model.demo {
                            Section {
                                Label("Sample data, not real servers", systemImage: "eye")
                                Button("Leave the sample") { model.leaveSample() }
                            }
                        }
                        content(status)
                        Section {} footer: { Freshness(status: status, failed: model.failed) }
                    }
                } else if model.failed {
                    ContentUnavailableView("Can’t reach Schnauzer", systemImage: "wifi.slash", description: Text("Check your connection. It tries again by itself."))
                } else if model.status != nil {
                    ContentUnavailableView("Waiting for the first report", systemImage: "clock", description: Text("Start the reporter at home and this fills in within a minute."))
                } else {
                    ProgressView("Loading…")
                }
            }
            .navigationTitle(title)
            .navigationDestination(for: String.self) { ServerView(name: $0) }
            .refreshable { await model.refresh() }
            .toolbar {
                Button { settings = true } label: { Label("Settings", systemImage: "gearshape") }
            }
            .sheet(isPresented: $settings) { SettingsView() }
        }
    }
}

struct Freshness: View {
    let status: Status
    let failed: Bool

    var body: some View {
        TimelineView(.periodic(from: .now, by: 30)) { time in
            VStack(alignment: .leading, spacing: 4) {
                if failed { Label("Can’t reach Schnauzer right now.", systemImage: "wifi.slash").foregroundStyle(Color.warn) }
                if let at = status.reported { Text("Last report \(Words.ago(at, now: time.date)).") }
            }
        }
    }
}

struct SettingsView: View {
    @EnvironmentObject private var model: Model
    @Environment(\.dismiss) private var dismiss
    @State private var sure = false

    var body: some View {
        NavigationStack {
            List {
                if let link = model.link, !model.demo {
                    Section {
                        LabeledContent("Server", value: link.server.host ?? "")
                        LabeledContent("Linked as", value: link.name)
                        Link("Open the web page", destination: link.server)
                    }
                }
                Section {
                    if model.demo {
                        Button("Leave the sample") { model.leaveSample() }
                    } else {
                        Button("Unlink this iPhone", role: .destructive) { sure = true }
                    }
                } footer: {
                    Text("Schnauzer is view only. Alerts come through Howl, in the Dogear app.")
                }
            }
            .navigationTitle("Settings")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("Done") { dismiss() } }
            .confirmationDialog("Unlink this iPhone?", isPresented: $sure, titleVisibility: .visible) {
                Button("Unlink", role: .destructive) { Task { await model.unlink() } }
            } message: { Text("You’ll need a new link code from the web page to use it again.") }
        }
    }
}

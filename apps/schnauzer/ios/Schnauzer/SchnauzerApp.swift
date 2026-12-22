import SwiftUI
import WidgetKit

@main
struct SchnauzerApp: App {
    @StateObject private var model = Model()
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            Group {
                if model.link == nil { PairView() } else { MainView() }
            }
            .environmentObject(model)
            .onOpenURL { model.open($0) }
        }
        .onChange(of: phase) { _, now in
            if now == .active { Task { await model.refresh() } }
            if now == .background { WidgetCenter.shared.reloadAllTimelines() }
        }
    }
}

/// The link and the latest status. The last good status is kept on the phone, so the app opens
/// with something to show and says how old it is.
@MainActor
final class Model: ObservableObject {
    @Published private(set) var link: PairLink?
    @Published private(set) var status: Status?
    @Published private(set) var failed = false
    @Published var notice: String?
    @Published var tab = Tab.overview
    @Published var path: [String] = [] // servers opened from the overview
    enum Tab: String { case overview, stacks, downloads, activity }

    @Published private(set) var demo = false // showing made-up data; nothing is sent or saved
    private var loading = false

    init() {
        #if DEBUG
        if let sample = Demo.fromLaunch() {
            demo = true
            link = sample.link
            status = sample.status
            tab = sample.tab
            path = sample.server.map { [$0] } ?? []
            return
        }
        #endif
        link = Keychain.load()
        if link != nil { status = Self.saved() }
    }

    func open(_ url: URL) { if url.host == "pair" { pair(with: url.absoluteString) } }

    @discardableResult
    func pair(with text: String) -> Bool {
        guard let parsed = PairLink.parse(text) else { return false }
        demo = false
        Keychain.save(parsed)
        status = nil; failed = false; notice = nil; tab = .overview; path = []
        link = parsed
        WidgetCenter.shared.reloadAllTimelines()
        Task { await refresh() }
        return true
    }

    func refresh() async {
        guard let link, !demo, !loading else { return }
        loading = true
        defer { loading = false }
        do {
            let fresh = try await APIClient(link: link).status()
            guard self.link == link else { return }
            status = fresh; failed = false
            Self.save(fresh)
        } catch SchnauzerError.notLinked {
            if self.link == link { forget(because: "This iPhone was removed on the web page. Link it again to continue.") }
        } catch {
            if self.link == link && !Task.isCancelled { failed = true }
        }
    }

    func history(host: String, hours: Int) async throws -> [Point] {
        if demo { return Demo.points(hours: hours) }
        guard let link else { throw SchnauzerError.notLinked }
        return try await APIClient(link: link).history(host: host, hours: hours)
    }

    /// Looks around with made-up data, before linking.
    func showSample() {
        guard link == nil else { return }
        demo = true; failed = false; notice = nil; tab = .overview; path = []
        status = Demo.sample(problems: true)
        link = Demo.link
    }

    func leaveSample() {
        guard demo else { return }
        link = nil; status = nil; path = []
        demo = false
    }

    /// Unlinks here and, when it can be reached, on the server too.
    func unlink() async {
        guard let link, !demo else { return }
        let told = (try? await APIClient(link: link).unlink()) != nil
        forget(because: told ? nil : "Unlinked on this iPhone. Schnauzer couldn’t be reached, so remove it on the web page too.")
    }

    private func forget(because reason: String?) {
        Keychain.delete()
        try? FileManager.default.removeItem(at: Self.file)
        status = nil; failed = false; notice = reason
        link = nil
        WidgetCenter.shared.reloadAllTimelines()
    }

    // MARK: The saved copy

    private static let file = URL.applicationSupportDirectory.appending(path: "status.json")
    private static func save(_ status: Status) {
        try? FileManager.default.createDirectory(at: .applicationSupportDirectory, withIntermediateDirectories: true)
        try? JSONEncoder().encode(status).write(to: file, options: [.atomic, .completeFileProtection])
    }
    private static func saved() -> Status? {
        (try? Data(contentsOf: file)).flatMap { try? JSONDecoder().decode(Status.self, from: $0) }
    }
}

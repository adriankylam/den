import SwiftUI
import WebKit

/// One web view for the whole app, kept alive so the app's offline data and sync stay warm.
/// It loads the web app bundled in the app (Web/) from pedigree-app://localhost, and the scheme
/// handler below sends /api/* to the server with this device's token (the page never sees it).
@MainActor
final class WebHost: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
    static let shared = WebHost()
    static let scheme = "pedigree-app"
    static let origin = URL(string: "pedigree-app://localhost/")!

    private(set) lazy var webView: WKWebView = makeWebView()
    private let assets = WebAssets()
    weak var session: Session?
    private var loaded = false

    private func makeWebView() -> WKWebView {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(assets, forURLScheme: Self.scheme)
        config.websiteDataStore = .default()
        let controller = WKUserContentController()
        // Tell the page it's inside the app before any of its scripts run.
        controller.addUserScript(WKUserScript(
            source: "document.documentElement.dataset.shell = 'ios';",
            injectionTime: .atDocumentStart, forMainFrameOnly: true))
        controller.add(self, name: "pedigree")
        config.userContentController = controller
        let view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = self
        view.allowsBackForwardNavigationGestures = false
        view.scrollView.contentInsetAdjustmentBehavior = .never
        view.isOpaque = false
        view.backgroundColor = .systemBackground
        #if DEBUG
        view.isInspectable = true
        #endif
        assets.onSignedOut = { [weak self] message in
            Task { @MainActor in self?.session?.signOut(reason: message) }
        }
        return view
    }

    func configure(link: PairLink, session: Session) {
        self.session = session
        assets.link = link
        if !loaded {
            loaded = true
            webView.load(URLRequest(url: Self.origin))
        }
    }

    /// Shows a route such as "#/t/<tree>/x/I1" in the web app.
    func show(route: String) {
        let hash = route.hasPrefix("#") ? route : "#/\(route)"
        if webView.url == nil { webView.load(URLRequest(url: URL(string: hash, relativeTo: Self.origin)!)); return }
        webView.evaluateJavaScript("location.hash = \(Self.jsString(hash))")
    }

    /// Clears the bundled page's stored family tree and starts fresh (after signing out).
    func reset() {
        assets.link = nil
        loaded = false
        WKWebsiteDataStore.default().removeData(
            ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast) {}
        webView.loadHTMLString("", baseURL: nil)
    }

    /// Removes the app's offline copy on this iPhone and starts it again (stays linked).
    func clearOffline() async {
        await WKWebsiteDataStore.default().removeData(
            ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast)
        if loaded { webView.load(URLRequest(url: Self.origin)) }
    }

    static func jsString(_ s: String) -> String {
        let data = try? JSONSerialization.data(withJSONObject: [s])
        let arr = data.flatMap { String(data: $0, encoding: .utf8) } ?? "[\"\"]"
        return String(arr.dropFirst().dropLast())
    }

    // Links to other sites open in Safari; the app itself stays on pedigree-app://.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = action.request.url else { return .cancel }
        if url.scheme == Self.scheme || url.scheme == "about" { return .allow }
        if action.targetFrame?.isMainFrame == false { return .cancel }
        if ["http", "https", "mailto", "tel"].contains(url.scheme ?? "") {
            await UIApplication.shared.open(url)
        }
        return .cancel
    }

    // Messages from the page: window.webkit.messageHandlers.pedigree.postMessage({ type: ... })
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        switch type {
        case "signout":
            session?.signOut(reason: nil)
        case "haptic":
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
        default:
            break
        }
    }
}

/// The app screen: the shared web view, full screen.
struct WebScreen: UIViewRepresentable {
    let route: String?
    @EnvironmentObject var session: Session

    func makeUIView(context: Context) -> UIView {
        let host = UIView()
        host.backgroundColor = .systemBackground
        return host
    }

    func updateUIView(_ host: UIView, context: Context) {
        guard let link = session.link else { return }
        let web = WebHost.shared
        web.configure(link: link, session: session)
        if web.webView.superview !== host {
            web.webView.removeFromSuperview()
            web.webView.translatesAutoresizingMaskIntoConstraints = false
            host.addSubview(web.webView)
            NSLayoutConstraint.activate([
                web.webView.leadingAnchor.constraint(equalTo: host.leadingAnchor),
                web.webView.trailingAnchor.constraint(equalTo: host.trailingAnchor),
                web.webView.topAnchor.constraint(equalTo: host.topAnchor),
                web.webView.bottomAnchor.constraint(equalTo: host.bottomAnchor),
            ])
        }
        if let route, context.coordinator.shown != route {
            context.coordinator.shown = route
            web.show(route: route)
        }
    }

    func makeCoordinator() -> Coordinator { Coordinator() }
    final class Coordinator { var shown: String? }
}

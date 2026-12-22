import Foundation
import WebKit

/// Serves the bundled web app, the shared stylesheet (live, with an offline copy) and proxies
/// /api/* to the server with the device token.
final class WebAssets: NSObject, @preconcurrency WKURLSchemeHandler, @unchecked Sendable {
    var link: PairLink? {
        get { lock.withLock { _link } }
        set { lock.withLock { _link = newValue } }
    }
    var onSignedOut: ((String) -> Void)?

    private var _link: PairLink?
    private let lock = NSLock()
    private var running = Set<ObjectIdentifier>()
    private let root = Bundle.main.resourceURL!.appendingPathComponent("Web")
    static let liveStylesheet = URL(string: "https://adrianlam.com/shared/1/mini.css")!


    static let types: [String: String] = [
        "html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8",
        "svg": "image/svg+xml", "png": "image/png", "webp": "image/webp", "jpg": "image/jpeg", "ico": "image/x-icon", "json": "application/json",
        "webmanifest": "application/manifest+json", "txt": "text/plain; charset=utf-8",
    ]

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        lock.withLock { _ = running.insert(ObjectIdentifier(task)) }
        let url = task.request.url!
        let path = url.path.isEmpty ? "/" : url.path
        if path.hasPrefix("/api/") { return proxy(task, path: path, query: url.query) }
        if path == "/shared/mini.css" { return stylesheet(task) }
        serveFile(task, path: path)
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
        lock.withLock { _ = running.remove(ObjectIdentifier(task)) }
    }

    private func isRunning(_ task: WKURLSchemeTask) -> Bool {
        lock.withLock { running.contains(ObjectIdentifier(task)) }
    }

    private func finish(_ task: WKURLSchemeTask, status: Int, headers: [String: String], body: Data) {
        DispatchQueue.main.async {
            guard self.isRunning(task) else { return }
            let res = HTTPURLResponse(url: task.request.url!, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers)!
            task.didReceive(res)
            task.didReceive(body)
            task.didFinish()
            self.lock.withLock { _ = self.running.remove(ObjectIdentifier(task)) }
        }
    }

    private func fail(_ task: WKURLSchemeTask, _ error: Error) {
        DispatchQueue.main.async {
            guard self.isRunning(task) else { return }
            task.didFailWithError(error)
            self.lock.withLock { _ = self.running.remove(ObjectIdentifier(task)) }
        }
    }

    private func serveFile(_ task: WKURLSchemeTask, path: String) {
        var rel = path.hasSuffix("/") ? path + "index.html" : path
        rel = String(rel.drop(while: { $0 == "/" }))
        let file = root.appendingPathComponent(rel).standardizedFileURL
        guard file.path.hasPrefix(root.standardizedFileURL.path), let data = try? Data(contentsOf: file) else {
            return finish(task, status: 404, headers: ["Content-Type": "text/plain"], body: Data("Not found".utf8))
        }
        var headers = ["Content-Type": Self.types[file.pathExtension.lowercased()] ?? "application/octet-stream",
                       "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff"]
        if file.pathExtension == "html" { headers["Content-Security-Policy"] = WebSettings.csp }
        finish(task, status: 200, headers: headers, body: data)
    }

    /// The shared stylesheet. The last copy (or the bundled one) is served at once, so the app
    /// never waits on the network to start (the page's scripts wait for this file); the live copy
    /// is then fetched in the background and used from the next start, like the website's updates.
    private func stylesheet(_ task: WKURLSchemeTask) {
        let headers = ["Content-Type": "text/css; charset=utf-8"]
        let kept = (try? Data(contentsOf: Self.keptStylesheet)) ?? (try? Data(contentsOf: root.appendingPathComponent("shared/mini.css"))) ?? Data()
        finish(task, status: 200, headers: headers, body: kept)
        Self.refreshStylesheet()
    }

    static let keptStylesheet = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("mini.css")
    private static let refreshLock = NSLock()
    nonisolated(unsafe) private static var lastRefresh = Date.distantPast

    /// At most once an hour.
    static func refreshStylesheet() {
        let due: Bool = refreshLock.withLock {
            guard Date().timeIntervalSince(lastRefresh) > 3600 else { return false }
            lastRefresh = Date()
            return true
        }
        guard due else { return }
        var req = URLRequest(url: liveStylesheet)
        req.timeoutInterval = 15
        URLSession.shared.dataTask(with: req) { data, res, _ in
            guard let data, (res as? HTTPURLResponse)?.statusCode == 200, !data.isEmpty,
                  String(data: data.prefix(2048), encoding: .utf8)?.contains("<html") != true else { return }
            try? data.write(to: keptStylesheet, options: .atomic)
        }.resume()
    }

    private static let forwardRequestHeaders = ["Content-Type", "Accept", WebSettings.header, "If-None-Match"]
    private static let forwardResponseHeaders = ["Content-Type", "Cache-Control", "Content-Disposition", "ETag", "Retry-After", "Content-Security-Policy", "X-Content-Type-Options"]

    /// /api/v1/* goes to /api/app/v1/* with the device token; /api/public/* goes as it is, in an app
    /// that has it.
    private func proxy(_ task: WKURLSchemeTask, path: String, query: String?) {
        guard let link else {
            return finish(task, status: 401, headers: ["Content-Type": "application/json"],
                          body: WebSettings.errorBody("device_signin", "This device isn't linked yet"))
        }
        let serverPath: String
        if path.hasPrefix("/api/v1/") { serverPath = "/api/app/v1/" + path.dropFirst("/api/v1/".count) }
        else if WebSettings.publicAPI, path.hasPrefix("/api/public/") { serverPath = path }
        else { return finish(task, status: 404, headers: ["Content-Type": "application/json"], body: WebSettings.errorBody("not_found", "Not found")) }

        var parts = URLComponents(url: link.server, resolvingAgainstBaseURL: false)!
        parts.percentEncodedPath = serverPath
        parts.percentEncodedQuery = query
        var req = URLRequest(url: parts.url!)
        let original = task.request
        req.httpMethod = original.httpMethod ?? "GET"
        for name in Self.forwardRequestHeaders {
            if let v = original.value(forHTTPHeaderField: name) { req.setValue(v, forHTTPHeaderField: name) }
        }
        if serverPath.hasPrefix("/api/app/") { req.setValue("Bearer \(link.token)", forHTTPHeaderField: "Authorization") }
        req.httpBody = original.httpBody ?? original.httpBodyStream.map(Self.readAll)
        req.timeoutInterval = 30

        URLSession.shared.dataTask(with: req) { data, res, error in
            if let error { return self.fail(task, error) }
            guard let http = res as? HTTPURLResponse else { return self.fail(task, URLError(.badServerResponse)) }
            var headers: [String: String] = [:]
            for name in Self.forwardResponseHeaders {
                if let v = http.value(forHTTPHeaderField: name) { headers[name] = v }
            }
            let body = data ?? Data()
            if http.statusCode == 401, let reason = WebSettings.signedOut(body) {
                self.onSignedOut?(reason)
            }
            self.finish(task, status: http.statusCode, headers: headers, body: body)
        }.resume()
    }

    private static func readAll(_ stream: InputStream) -> Data {
        var data = Data()
        stream.open()
        defer { stream.close() }
        var buffer = [UInt8](repeating: 0, count: 64 * 1024)
        while stream.hasBytesAvailable {
            let n = stream.read(&buffer, maxLength: buffer.count)
            if n <= 0 { break }
            data.append(buffer, count: n)
        }
        return data
    }
}

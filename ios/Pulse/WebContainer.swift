import SwiftUI
import WebKit
import UniformTypeIdentifiers

/// Hosts the shared web app. Files are served from the bundled `web/` folder over a custom
/// `pulse://` scheme so ES modules and IndexedDB behave like a normal web origin.
struct WebContainer: UIViewRepresentable {
    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(LocalScheme(), forURLScheme: LocalScheme.scheme)
        config.websiteDataStore = .default()

        let bridge = Bridge.shared
        config.userContentController.addScriptMessageHandler(bridge, contentWorld: .page, name: "pulse")
        let marker = WKUserScript(
            source: "window.__PULSE_NATIVE__ = { platform: 'ios', version: '\(Bundle.main.infoDictionary?["CFBundleShortVersionString"] ?? "1.0")' };",
            injectionTime: .atDocumentStart, forMainFrameOnly: true)
        config.userContentController.addUserScript(marker)

        let web = WKWebView(frame: .zero, configuration: config)
        web.isOpaque = false
        web.backgroundColor = UIColor(red: 7 / 255, green: 8 / 255, blue: 15 / 255, alpha: 1)
        web.scrollView.backgroundColor = web.backgroundColor
        web.scrollView.contentInsetAdjustmentBehavior = .never // the page handles safe areas itself
        web.scrollView.bounces = true
        web.allowsBackForwardNavigationGestures = false
        #if DEBUG
        web.isInspectable = true
        #endif
        bridge.webView = web
        web.load(URLRequest(url: URL(string: "\(LocalScheme.scheme)://app/index.html")!))
        return web
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}
}

final class LocalScheme: NSObject, WKURLSchemeHandler {
    static let scheme = "pulse"
    private let root = Bundle.main.resourceURL!.appendingPathComponent("web", isDirectory: true)
    /// Tasks WebKit has cancelled; answering them would crash, so tile fetches check this first.
    private var stopped = Set<ObjectIdentifier>()

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        var path = url.path
        if path.isEmpty || path == "/" { path = "/index.html" }

        // Map tiles: pulse://app/tiles/{z}/{x}/{y}.png, served from the offline cache.
        let parts = path.split(separator: "/")
        if parts.count == 4, parts[0] == "tiles", let z = Int(parts[1]), let x = Int(parts[2]),
           let y = Int(parts[3].replacingOccurrences(of: ".png", with: "")) {
            let id = ObjectIdentifier(task)
            TileCache.shared.tile(z: z, x: x, y: y) { [weak self] data in
                guard let self, !self.stopped.contains(id) else { self?.stopped.remove(id); return }
                if let data { self.respond(task, url: url, status: 200, type: "image/png", data: data, cache: "max-age=604800") }
                else { self.respond(task, url: url, status: 504, type: "text/plain", data: Data()) }
            }
            return
        }

        let file = root.appendingPathComponent(String(path.dropFirst())).standardizedFileURL
        guard file.path.hasPrefix(root.standardizedFileURL.path), let data = try? Data(contentsOf: file) else {
            respond(task, url: url, status: 404, type: "text/plain", data: Data())
            return
        }
        let ext = file.pathExtension
        let mime = UTType(filenameExtension: ext)?.preferredMIMEType ?? "application/octet-stream"
        let type: String = switch ext {
        case "js": "text/javascript; charset=utf-8"
        case "webmanifest": "application/manifest+json; charset=utf-8"
        case "html", "css", "json", "svg", "txt": "\(mime); charset=utf-8"
        default: mime
        }
        respond(task, url: url, status: 200, type: type, data: data)
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
        stopped.insert(ObjectIdentifier(task))
    }

    private func respond(_ task: WKURLSchemeTask, url: URL, status: Int, type: String, data: Data, cache: String = "no-cache") {
        let res = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: [
            "Content-Type": type,
            "Content-Length": "\(data.count)",
            "Cache-Control": cache,
        ])!
        task.didReceive(res)
        task.didReceive(data)
        task.didFinish()
    }
}

/// Disk cache for OpenStreetMap tiles. A tile is downloaded once (when online) and then
/// served from the cache forever after, so any area you have looked at works offline.
final class TileCache {
    static let shared = TileCache()
    private let dir: URL = {
        let d = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("tiles", isDirectory: true)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        var v = d
        var rv = URLResourceValues()
        rv.isExcludedFromBackup = true
        try? v.setResourceValues(rv)
        return d
    }()
    private let session: URLSession = {
        let c = URLSessionConfiguration.default
        c.timeoutIntervalForRequest = 15
        // OpenStreetMap's tile policy asks apps to identify themselves.
        c.httpAdditionalHeaders = ["User-Agent": "Pulse-iOS/1.0 (personal activity tracker)"]
        return URLSession(configuration: c)
    }()

    /// Calls back on the main queue with the tile's PNG data, or nil when offline and not cached.
    func tile(z: Int, x: Int, y: Int, done: @escaping (Data?) -> Void) {
        guard (0...19).contains(z), x >= 0, y >= 0, x < (1 << z), y < (1 << z) else { done(nil); return }
        let file = dir.appendingPathComponent("\(z)-\(x)-\(y).png")
        if let data = try? Data(contentsOf: file) { done(data); return }
        let url = URL(string: "https://tile.openstreetmap.org/\(z)/\(x)/\(y).png")!
        session.dataTask(with: url) { data, response, _ in
            let ok = (response as? HTTPURLResponse)?.statusCode == 200 && data != nil
            if ok, let data { try? data.write(to: file, options: .atomic) }
            DispatchQueue.main.async { done(ok ? data : nil) }
        }.resume()
    }
}

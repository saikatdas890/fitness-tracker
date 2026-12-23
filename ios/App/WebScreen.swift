import SwiftUI
import UniformTypeIdentifiers
import WebKit

/// The web view with the app's screens
struct WebScreen: UIViewRepresentable {
    func makeUIView(context: Context) -> WKWebView {
        let setup = WKWebViewConfiguration()
        setup.setURLSchemeHandler(Files(), forURLScheme: Files.scheme)
        setup.allowsInlineMediaPlayback = true
        setup.mediaTypesRequiringUserActionForPlayback = []
        setup.userContentController.addScriptMessageHandler(Bridge.shared, contentWorld: .page, name: "fit")
        #if DEBUG
        let tell = "for (const k of ['error', 'warn']) { const was = console[k]; console[k] = (...a) => { was(...a); try { webkit.messageHandlers.fit.postMessage({ k: 'note', data: { text: k + ' ' + a.map(x => x?.stack || x?.message || String(x)).join(' ') } }); } catch {} }; } addEventListener('error', e => console.error(e.message || 'could not load ' + (e.target.src || e.target.href), e.filename || ''), true); addEventListener('unhandledrejection', e => console.error(e.reason)); addEventListener('securitypolicyviolation', e => console.error('policy', e.violatedDirective, e.blockedURI));"
        setup.userContentController.addUserScript(WKUserScript(source: tell, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        if let more = ProcessInfo.processInfo.environment["SCRIPT"] { setup.userContentController.addUserScript(WKUserScript(source: more, injectionTime: .atDocumentStart, forMainFrameOnly: true)) }   // from the tests
        #endif
        let view = WKWebView(frame: .zero, configuration: setup)
        view.navigationDelegate = context.coordinator
        view.uiDelegate = context.coordinator
        view.isOpaque = false
        view.backgroundColor = UIColor(named: "Background")
        view.scrollView.backgroundColor = .clear
        view.scrollView.contentInsetAdjustmentBehavior = .never   // the page leaves room for the notch by itself
        view.allowsLinkPreview = false
        #if DEBUG
        view.isInspectable = true
        #endif
        Bridge.shared.page = view
        #if DEBUG
        if Rehearsal.clean { WKWebsiteDataStore.default().removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast) { view.load(URLRequest(url: Files.start)) }; return view }
        #endif
        view.load(URLRequest(url: Files.start))
        return view
    }
    func updateUIView(_ view: WKWebView, context: Context) {}
    func makeCoordinator() -> Guide { Guide() }
}

/// Keeps the web view on its own pages, and hands links to the browser
final class Guide: NSObject, WKNavigationDelegate, WKUIDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = action.request.url else { return .cancel }
        if Files.own(url) || url.absoluteString == "about:blank" { return .allow }
        if action.navigationType == .linkActivated, url.scheme == "https" { _ = await UIApplication.shared.open(url) }   // only after a tap
        return .cancel
    }
    /// links that ask for a new window
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if action.navigationType == .linkActivated, let url = action.request.url, url.scheme == "https" { UIApplication.shared.open(url) }
        return nil
    }
    /// iOS has asked the person once for the camera already, so the page doesn't have to ask again
    func webView(_ webView: WKWebView, decideMediaCapturePermissionsFor origin: WKSecurityOrigin, initiatedBy frame: WKFrameInfo, type: WKMediaCaptureType) async -> WKPermissionDecision {
        origin.protocol == Files.scheme && origin.host == Files.host && frame.isMainFrame && type == .camera ? .grant : .deny
    }
    /// iOS may close the page to save memory: open it again
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.load(URLRequest(url: Files.start)) }
}

/// Serves the web app's files from inside this app
final class Files: NSObject, WKURLSchemeHandler {
    static let scheme = "app", host = "localhost", start = URL(string: "app://localhost/index.html")!
    static func own(_ url: URL) -> Bool { url.scheme == scheme && url.host() == host }
    private static let types = ["html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "mjs": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8", "json": "application/json; charset=utf-8", "webmanifest": "application/manifest+json", "svg": "image/svg+xml", "png": "image/png", "woff2": "font/woff2", "wasm": "application/wasm", "bin": "application/octet-stream"]

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, Files.own(url) else { return task.didFailWithError(URLError(.badURL)) }
        let path = url.path.isEmpty || url.path == "/" ? "/index.html" : url.path, file = Store.web.appendingPathComponent(path).standardizedFileURL
        guard file.path.hasPrefix(Store.web.standardizedFileURL.path + "/"), var data = try? Data(contentsOf: file, options: .mappedIfSafe) else {
            let missing = HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: nil)!
            task.didReceive(missing); task.didReceive(Data()); return task.didFinish()
        }
        /* 'self' in a page's security policy only covers web addresses, so this one is named */
        if path == "/index.html" { data = Data(String(decoding: data, as: UTF8.self).replacingOccurrences(of: "'self'", with: "'self' app://localhost").utf8) }
        let head = ["Content-Type": Files.types[file.pathExtension] ?? "application/octet-stream", "Content-Length": String(data.count), "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff"]
        task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: head)!); task.didReceive(data); task.didFinish()
    }
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

import CoreLocation
import UIKit
import WebKit

/// Answers what the screens ask for, and tells them what happened. The other side is js/phone.js.
@MainActor
final class Bridge: NSObject, WKScriptMessageHandlerWithReply {
    static let shared = Bridge()
    weak var page: WKWebView?
    private var open = false   // the page has loaded and listens
    private var awake: Bool { UIApplication.shared.applicationState != .background }

    // MARK: to the page

    /// It sleeps while the app is in the background, and catches up when it comes back
    func send(_ what: String, _ data: Any = NSNull()) {
        guard awake, let page, JSONSerialization.isValidJSONObject([data]), let json = try? JSONSerialization.data(withJSONObject: [data]) else { return }
        page.evaluateJavaScript("window.fitEvent && fitEvent('\(what)', \(String(decoding: json, as: UTF8.self))[0])", completionHandler: nil)
    }
    func cameToFront() {
        guard open else { return }
        send("live", Recorder.shared.state); send("inbox"); send("can", can); catchUp()
    }
    private func catchUp() { Task { await AutoRecorder.shared.lookBack(); await Health.shared.sync() } }

    // MARK: from the page

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) async -> (Any?, String?) {
        let from = message.frameInfo   // only this app's own page gets an answer
        guard from.isMainFrame, from.securityOrigin.protocol == Files.scheme, let body = message.body as? [String: Any], let what = body["k"] as? String else { return (nil, "unknown") }
        do { return (try await answer(what, body["data"] as? [String: Any] ?? [:]), nil) } catch { return (nil, error.localizedDescription) }
    }

    private func answer(_ what: String, _ data: [String: Any]) async throws -> Any {
        let recorder = Recorder.shared
        switch what {
        case "state": return recorder.state
        case "ready": recorder.ready(indoor: data["indoor"] as? Bool ?? false); return recorder.state
        case "arm": recorder.arm(data); return recorder.state
        case "begin": recorder.begin(data); return recorder.state
        case "pause": await recorder.pause(); return recorder.state
        case "resume": recorder.resume(); return recorder.state
        case "drop": recorder.drop(); return recorder.state
        case "finish": await recorder.finish(asked: true); return recorder.state

        case "sync": open = true; catchUp(); return true
        case "inbox": return Store.inbox()
        case "taken": Store.taken(data["file"] as? String ?? ""); return true

        case "keep":   // what recordings that start by themselves need to know
            if let kg = data["kg"] as? Double, kg >= 20, kg <= 400 { UserDefaults.standard.set(kg, forKey: "kg") }
            if let unit = data["unit"] as? String, ["km", "mi"].contains(unit) { UserDefaults.standard.set(unit, forKey: "unit") }
            return true
        case "can": return can
        case "auto": AutoRecorder.shared.turn(data["on"] as? Bool ?? false, least: data["least"] as? Double); return can
        case "health": try await Health.shared.turn(data["on"] as? Bool ?? false); return can
        case "scan": return try await Strap.shared.scan()
        case "strap": Strap.shared.use(data["id"] as? String, name: data["name"] as? String); return can
        case "settings": if let url = URL(string: UIApplication.openSettingsURLString) { _ = await UIApplication.shared.open(url) }; return can

        case "look":
            let theme = data["theme"] as? String
            page?.window?.overrideUserInterfaceStyle = theme == "dark" ? .dark : theme == "light" ? .light : .unspecified; return true
        case "share": return try await share(data)
        case "backup": if let text = data["text"] as? String { Store.backUp(text) }; return true
        case "backups":
            guard let file = Store.backups().first, let text = try? String(contentsOf: file, encoding: .utf8) else { return NSNull() }
            return text
        case "forget":   // the person deletes everything, so nothing may go on by itself either
            recorder.drop(); AutoRecorder.shared.turn(false, least: nil); try await Health.shared.turn(false); Strap.shared.use(nil, name: nil); try Store.forget(); return can
        case "note": note("page: \(data["text"] as? String ?? "")"); return true
        default: throw Trouble("This version of the app can’t do that.")
        }
    }

    var can: [String: Any] {
        let place = CLLocationManager().authorizationStatus
        return ["location": place == .authorizedAlways ? "always" : place == .authorizedWhenInUse ? "inUse" : place == .notDetermined ? "ask" : "denied", "health": Health.shared.on, "strap": Strap.shared.name ?? "", "auto": AutoRecorder.shared.on]
    }

    /// the share sheet, from which a file can be saved or sent. Resolves to whether something was done with it
    private func share(_ data: [String: Any]) async throws -> Bool {
        guard let name = data["name"] as? String, let text = data["data"] as? String, let bytes = Data(base64Encoded: text), let top = page?.window?.rootViewController else { throw Trouble("The file could not be made.") }
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true), file = folder.appendingPathComponent(name.replacingOccurrences(of: "/", with: "-"))
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true); try bytes.write(to: file)
        let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        sheet.popoverPresentationController?.sourceView = page; sheet.popoverPresentationController?.sourceRect = CGRect(x: page?.bounds.midX ?? 0, y: page?.bounds.maxY ?? 0, width: 0, height: 0)
        return await withCheckedContinuation { done in
            var over = false   // iOS also calls this when something in the sheet was cancelled and the sheet stays
            sheet.completionWithItemsHandler = { what, yes, _, _ in
                guard !over, yes || what == nil else { return }
                over = true; try? FileManager.default.removeItem(at: folder); done.resume(returning: yes)
            }
            var host = top; while let next = host.presentedViewController { host = next }
            host.present(sheet, animated: true)
        }
    }
}

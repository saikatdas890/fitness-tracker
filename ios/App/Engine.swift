import Foundation
import JavaScriptCore

/// js/track.js, the code that turns positions into a run, running without a page. So both versions of the app measure the same way,
/// and it goes on while iOS has put the web view to sleep.
final class Engine {
    private let js: JSContext
    private let it: JSValue
    private static let code: String = {
        let text = (try? String(contentsOf: Store.web.appendingPathComponent("js/track.js"), encoding: .utf8)) ?? ""
        return text.replacingOccurrences(of: "(?m)^export ", with: "", options: .regularExpression)
    }()

    init?(_ options: [String: Any]) {
        guard JSONSerialization.isValidJSONObject(options), let js = JSContext() else { return nil }
        js.exceptionHandler = { _, error in note("engine: \(error?.toString() ?? "unknown")") }
        js.evaluateScript(Engine.code)
        js.evaluateScript("var make = o => recorder(JSON.parse(o)), drawing = e => sketch(e.points()), finish = (e, t) => JSON.stringify(e.end(t)), now = (e, t) => JSON.stringify(e.state(t)), words = e => e.take().map(x => x.text);")
        guard let data = try? JSONSerialization.data(withJSONObject: options), let it = js.objectForKeyedSubscript("make")?.call(withArguments: [String(decoding: data, as: UTF8.self)]), it.isObject else { return nil }
        self.js = js
        self.it = it
    }

    /// one thing that happened, in the form it is also kept on disk: [what, ms, ...]
    func play(_ event: [Any]) {
        guard let what = event.first as? String, event.count > 1 else { return }
        let rest = Array(event.dropFirst())
        switch what {
        case "b": it.invokeMethod("begin", withArguments: rest)
        case "f" where rest.count >= 7:
            it.invokeMethod("fix", withArguments: [["t": rest[0], "lat": rest[1], "lng": rest[2], "acc": rest[3], "alt": rest[4], "altAcc": rest[5], "speed": rest[6]]])
        case "s": it.invokeMethod("steps", withArguments: rest.count > 2 && !(rest[2] is NSNull) ? [rest[1], rest[0], rest[2]] : [rest[1], rest[0]])
        case "h": it.invokeMethod("heart", withArguments: [rest[1], rest[0]])
        case "p": it.invokeMethod("pause", withArguments: rest)
        case "r": it.invokeMethod("resume", withArguments: rest)
        default: break
        }
    }
    func state(_ t: Double) -> [String: Any] { Engine.read(ask("now", t)) ?? [:] }
    func words() -> [String] { js.objectForKeyedSubscript("words")?.call(withArguments: [it])?.toArray() as? [String] ?? [] }
    func drawing() -> String { js.objectForKeyedSubscript("drawing")?.call(withArguments: [it])?.toString() ?? "" }
    /// { run, track }
    func end(_ t: Double) -> [String: Any]? { Engine.read(ask("finish", t)) }

    private func ask(_ name: String, _ t: Double) -> String? { js.objectForKeyedSubscript(name)?.call(withArguments: [it, t])?.toString() }
    private static func read(_ text: String?) -> [String: Any]? { text.flatMap { try? JSONSerialization.jsonObject(with: Data($0.utf8)) as? [String: Any] } }
}

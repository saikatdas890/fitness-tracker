#if DEBUG
import CoreLocation
import WebKit

/// Lets the tests start from nothing, and play a walk that nobody started: the simulator has no motion chip that could notice one.
@MainActor
enum Rehearsal {
    private static var words: [String] { CommandLine.arguments }

    static func prepare() {
        if words.contains("-reset") {
            Store.clearEvents(); Store.inbox().forEach { Store.taken($0["file"] as? String ?? "") }
            UserDefaults.standard.removePersistentDomain(forName: Bundle.main.bundleIdentifier!)
            try? FileManager.default.removeItem(at: Store.documents.appendingPathComponent("Backups"))
        }
        if words.contains("-alone") {
            UserDefaults.standard.set(0.4, forKey: "least")
            Task {
                try? await Task.sleep(for: .seconds(4))
                Recorder.shared.beginBySelf(since: Date().addingTimeInterval(-60), from: CLLocation(latitude: 12.9721, longitude: 77.5919))
                try? await Task.sleep(for: .seconds(40))
                await Recorder.shared.finish()
            }
        }
    }
    /// before the page is opened, or it would still find its old records
    static var clean: Bool { words.contains("-reset") }
}
#endif

import ActivityKit
import Foundation

/// The card on the lock screen and in the Dynamic Island while a recording that someone started is running.
@MainActor
final class LiveCard {
    private var card: Activity<RunCard>?, shown = Date.distantPast

    func start(kind: String, at moment: Date) {
        for old in Activity<RunCard>.activities { Task { await old.end(nil, dismissalPolicy: .immediate) } }   // left over from before the app was closed
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        let first = RunCard.ContentState(far: "0.00", unit: UserDefaults.standard.string(forKey: "unit") ?? "km", pace: "–", heart: 0, zero: moment, time: "0:00", paused: false)
        do { card = try Activity.request(attributes: RunCard(kind: kind), content: .init(state: first, staleDate: nil)) } catch { note("card: \(error.localizedDescription)") }
    }
    /// numbers: from state() in js/track.js
    func update(_ numbers: [String: Any], unit: String) {
        guard let card else { return }
        let metres = numbers["m"] as? Double ?? 0, seconds = numbers["s"] as? Double ?? 0, avg = numbers["avg"] as? Double ?? 0, per = unit == "mi" ? 1609.344 : 1000
        let mode = numbers["mode"] as? String ?? "on"
        let state = RunCard.ContentState(far: String(format: "%.2f", (metres / per * 100).rounded(.down) / 100), unit: unit, pace: avg > 0 && avg < 3600 ? Self.clock(avg * per / 1000) : "–",
                                         heart: numbers["hr"] as? Int ?? 0, zero: Date().addingTimeInterval(-seconds), time: Self.clock(seconds), paused: mode != "on")
        Task { await card.update(.init(state: state, staleDate: Date().addingTimeInterval(120))) }
    }
    func end() {
        guard let card else { return }
        self.card = nil
        Task { await card.end(nil, dismissalPolicy: .immediate) }
    }
    static func clock(_ s: Double) -> String { let n = Int(s.rounded()); return n >= 3600 ? String(format: "%d:%02d:%02d", n / 3600, n / 60 % 60, n % 60) : String(format: "%d:%02d", n / 60, n % 60) }
}

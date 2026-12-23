import ActivityKit
import Foundation

/// What the lock screen shows during a run. Shared by the app, which fills it, and the widget, which draws it.
struct RunCard: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var far: String        // "3.42"
        var unit: String       // "km"
        var pace: String       // "5:31"
        var heart: Int         // 0 when there is none
        var zero: Date         // when the clock would have started had there been no pauses, so it can run by itself
        var time: String       // the clock while it is paused
        var paused: Bool
    }
    var kind: String           // "run" or "walk"
}

import CoreLocation
import CoreMotion
import UserNotifications
import UIKit

/// Records walks and runs that nobody started. iOS wakes the app when the phone has left the place where it last rested.
/// The phone's motion chip then says whether someone is on foot, and since when. Until that happens nothing runs, which spares the battery.
@MainActor
final class AutoRecorder: NSObject {
    static let shared = AutoRecorder()
    private let places = CLLocationManager(), motion = CMMotionActivityManager(), pedometer = CMPedometer()
    private let keep = UserDefaults.standard
    private var watching = false, tries = 0

    var on: Bool { keep.bool(forKey: "auto") }
    /// minutes a walk has to last to be kept
    var least: Double { let n = keep.double(forKey: "least"); return n > 0 ? n : 10 }

    private override init() { super.init(); places.delegate = self; places.desiredAccuracy = kCLLocationAccuracyNearestTenMeters }

    func turn(_ on: Bool, least: Double?) {
        if let least { keep.set(least, forKey: "least") }
        let was = self.on; keep.set(on, forKey: "auto")
        guard on else { return stop() }
        if !was {
            keep.set(Date().timeIntervalSince1970, forKey: "looked")
            if places.authorizationStatus == .notDetermined || places.authorizationStatus == .authorizedWhenInUse { places.requestAlwaysAuthorization() }
            motion.queryActivityStarting(from: Date().addingTimeInterval(-60), to: Date(), to: .main) { _, _ in }   // asks for access to motion
            UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { _, _ in }
        }
        start()
    }
    func start() {
        guard on, places.authorizationStatus == .authorizedAlways else { return }
        places.startMonitoringSignificantLocationChanges()
        places.startMonitoringVisits()
        if places.monitoredRegions.isEmpty { places.requestLocation() }
    }
    private func stop() {
        places.stopMonitoringSignificantLocationChanges(); places.stopMonitoringVisits(); places.monitoredRegions.forEach { places.stopMonitoring(for: $0) }; motion.stopActivityUpdates(); watching = false; rest = nil   // it is most often someone's home
        if Recorder.shared.bySelf { Recorder.shared.drop() }
    }

    // MARK: the place where the phone rests

    private var rest: CLLocation? {
        get { (keep.array(forKey: "rest") as? [Double]).flatMap { $0.count == 3 ? CLLocation(coordinate: .init(latitude: $0[0], longitude: $0[1]), altitude: $0[2], horizontalAccuracy: 20, verticalAccuracy: 20, timestamp: .distantPast) : nil } }
        set { keep.set(newValue.map { [$0.coordinate.latitude, $0.coordinate.longitude, $0.altitude] }, forKey: "rest") }
    }
    private func settle(_ place: CLLocation) {
        places.monitoredRegions.forEach { places.stopMonitoring(for: $0) }; rest = place
        let around = CLCircularRegion(center: place.coordinate, radius: 120, identifier: "here"); around.notifyOnEntry = false; around.notifyOnExit = true
        places.startMonitoring(for: around)
    }

    // MARK: is someone on foot?

    private func check(_ place: CLLocation?) {
        guard on, Recorder.shared.phase == .off, CMMotionActivityManager.isActivityAvailable() else { return }
        let task = UIApplication.shared.beginBackgroundTask()
        let now = Date()
        motion.queryActivityStarting(from: now.addingTimeInterval(-1800), to: now, to: .main) { list, _ in
            MainActor.assumeIsolated {
                defer { if task != .invalid { UIApplication.shared.endBackgroundTask(task) } }
                guard Recorder.shared.phase == .off else { return }
                if let since = OnFoot.since(OnFoot.seen(list ?? []), now: now) {
                    self.tries = 0
                    let from = self.rest.flatMap { rest in place.map { rest.distance(from: $0) < max(150, now.timeIntervalSince(since) * 3) } ?? true ? rest : nil }
                    Recorder.shared.beginBySelf(since: since, from: from)
                    self.watch()
                } else if let place { self.settle(place) }
            }
        }
    }
    /// ends it early when the phone gets into a car or onto a bicycle
    private func watch() {
        guard !watching else { return }; watching = true
        motion.startActivityUpdates(to: .main) { now in
            MainActor.assumeIsolated {
                guard Recorder.shared.bySelf else { self.motion.stopActivityUpdates(); self.watching = false; if let last = Recorder.shared.last { self.settle(last) }; return }
                if let now, now.automotive || now.cycling, now.confidence != .low { Task { await Recorder.shared.end(at: now.startDate) } }
            }
        }
    }

    func announce(_ run: [String: Any], began: Date) {
        if let last = Recorder.shared.last { settle(last) }
        let metres = run["m"] as? Double ?? 0, seconds = run["s"] as? Double ?? 0, miles = keep.string(forKey: "unit") == "mi"
        let hour = Calendar.current.component(.hour, from: began), part = hour < 4 ? "Night" : hour < 12 ? "Morning" : hour < 17 ? "Afternoon" : hour < 21 ? "Evening" : "Night"
        let card = UNMutableNotificationContent()
        card.title = "\(part) \(run["type"] as? String ?? "walk") recorded"
        card.body = String(format: "%.1f %@ in %.0f min", metres / (miles ? 1609.344 : 1000), miles ? "mi" : "km", seconds / 60)
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: UUID().uuidString, content: card, trigger: nil))
    }

    // MARK: looking back

    /// Walks and runs of the last days that were missed, found from the phone's step counter when the app is opened. They have no route.
    func lookBack() async {
        guard on, Recorder.shared.phase == .off, CMMotionActivityManager.isActivityAvailable(), CMPedometer.isDistanceAvailable() else { return }
        let now = Date(), from = max(Date(timeIntervalSince1970: keep.double(forKey: "looked")), now.addingTimeInterval(-6.9 * 86400))
        guard now.timeIntervalSince(from) > least * 60 else { return }
        let list: [CMMotionActivity] = await withCheckedContinuation { done in motion.queryActivityStarting(from: from, to: now, to: .main) { l, _ in done.resume(returning: l ?? []) } }
        let spans = OnFoot.spans(OnFoot.seen(list), until: now); var found = false
        for span in spans where span.end.timeIntervalSince(span.start) >= least * 60 {
            let data: CMPedometerData? = await withCheckedContinuation { done in pedometer.queryPedometerData(from: span.start, to: span.end) { d, _ in done.resume(returning: d) } }
            guard let metres = data?.distance?.doubleValue, metres > 200, let steps = data?.numberOfSteps.doubleValue else { continue }
            let item: [String: Any] = ["steps": ["t": span.start.ms, "type": span.running ? "run" : "walk", "m": metres, "s": span.moving, "total": span.end.timeIntervalSince(span.start), "steps": steps]]
            if Store.put(item) { found = true }
        }
        /* a walk that is still going on is looked at the next time */
        let open = spans.last.map { now.timeIntervalSince($0.end) < 300 ? $0.start : now } ?? now
        keep.set(open.timeIntervalSince1970, forKey: "looked")
        if found { Bridge.shared.send("inbox") }
    }
}

extension AutoRecorder: CLLocationManagerDelegate {
    nonisolated func locationManager(_ manager: CLLocationManager, didExitRegion region: CLRegion) { MainActor.assumeIsolated { check(manager.location) } }
    nonisolated func locationManager(_ manager: CLLocationManager, didVisit visit: CLVisit) { MainActor.assumeIsolated { if visit.departureDate != .distantFuture { check(manager.location) } else { settle(CLLocation(latitude: visit.coordinate.latitude, longitude: visit.coordinate.longitude)) } } }
    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) { MainActor.assumeIsolated { check(locations.last) } }
    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) { note("auto: \(error.localizedDescription)") }
    nonisolated func locationManager(_ manager: CLLocationManager, monitoringDidFailFor region: CLRegion?, withError error: Error) { note("region: \(error.localizedDescription)") }
    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) { MainActor.assumeIsolated { start(); Bridge.shared.send("can", Bridge.shared.can) } }
}

/// What the motion chip saw, read as walks. It reports a change of activity, not the time in between, and changes its mind at every crossing.
enum OnFoot {
    enum Kind { case walk, run, ride, other }
    struct Seen { var start: Date, kind: Kind, sure: Bool }
    struct Span { var start: Date, end: Date, moving: Double, running: Bool }

    static func seen(_ list: [CMMotionActivity]) -> [Seen] {
        list.map { Seen(start: $0.startDate, kind: $0.running ? .run : $0.walking ? .walk : $0.automotive || $0.cycling ? .ride : .other, sure: $0.confidence != .low) }
    }
    /// stretches on foot; a rest of up to three minutes belongs to them, a ride never does
    static func spans(_ list: [Seen], until: Date) -> [Span] {
        var out: [Span] = [], ran = 0.0, open: Span?
        func close() { if var s = open { s.running = ran > s.moving / 2; out.append(s) }; open = nil; ran = 0 }
        for (i, a) in list.enumerated() {
            let end = i + 1 < list.count ? list[i + 1].start : until, long = end.timeIntervalSince(a.start)
            switch a.kind {
            case .walk, .run:
                if let s = open, a.start.timeIntervalSince(s.end) > 180 { close() }
                var s = open ?? Span(start: a.start, end: end, moving: 0, running: false)
                s.end = end; s.moving += long; if a.kind == .run { ran += long }
                open = s
            case .ride where a.sure: close()
            default: break
            }
        }
        close(); return out
    }
    /// Since when someone has been on foot, or nil when they are not. A minute of it is enough, a few steps to the kitchen are not
    static func since(_ list: [Seen], now: Date) -> Date? {
        guard let s = spans(list, until: now).last, now.timeIntervalSince(s.end) < 90, s.moving >= 60 else { return nil }; return s.start
    }
}

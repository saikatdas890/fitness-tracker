import CoreLocation
import CoreMotion
import UIKit

/// Records a run or a walk, also while the phone is locked. The screens in js/live.js start and stop it and show what it says.
@MainActor
final class Recorder: NSObject {
    static let shared = Recorder()

    enum Phase: String {
        case off
        case ready   // finding the position before the start
        case wait    // starts once the person moves
        case on
    }
    private(set) var phase = Phase.off
    private(set) var bySelf = false                    // started by AutoRecorder, without anyone asking
    private var kind = "run", indoor = false, goal: Any = NSNull(), speaks = true
    private var trouble = "", fix: [String: Any]?
    private var engine: Engine?, numbers: [String: Any] = [:]
    private var line = "", drawn = Date.distantPast
    private var armed: [String: Any] = [:], before: [CLLocation] = []   // what to start with, and what was heard while waiting for it
    private(set) var route: [CLLocation] = []          // for Apple Health
    private(set) var last: CLLocation?
    private var fast: Date?                            // since when it has been faster than anyone runs

    private let places = CLLocationManager()
    private let pedometer = CMPedometer(), altimeter = CMAltimeter()
    private var ground: Double?, rise: Double?         // height at the start, and how much the barometer says it has changed
    private var began = Date(), heard = Date(), asking = false   // steps: counted since when, when there was last news, whether it has been asked for
    private var clock: Timer?
    private let voice = Voice()
    private let live = LiveCard()

    private override init() {
        super.init()
        places.delegate = self
        places.desiredAccuracy = kCLLocationAccuracyBest
        places.distanceFilter = kCLDistanceFilterNone
        places.activityType = .fitness
        places.pausesLocationUpdatesAutomatically = false
        places.showsBackgroundLocationIndicator = true
    }

    // MARK: what the screens ask for

    func ready(indoor: Bool) {
        guard phase == .off || phase == .ready else { return }
        phase = .ready; self.indoor = indoor; trouble = ""; fix = nil
        if !indoor { look() } else {
            places.stopUpdatingLocation()
            if !CMPedometer.isStepCountingAvailable() || [.denied, .restricted].contains(CMPedometer.authorizationStatus()) { trouble = "steps" }
        }
        tell()
    }
    func arm(_ options: [String: Any]) {
        guard phase != .on else { return }
        take(options); armed = options; phase = .wait; before = []
        look(background: true); startClock()
        if speaks { voice.say(["Ready. Recording starts when you move."]) }
        tell()
    }
    func begin(_ options: [String: Any]) {
        guard phase != .on else { return }
        take(options); start(options, at: Date(), from: [])
    }
    func pause() { play(["p", Date().ms]); tick() }
    func resume() { play(["r", Date().ms]); tick() }
    func drop() { stop(); Store.clearEvents(); tell() }

    /// Ends the recording and leaves it for the screens to pick up. Returns once it is on disk.
    /// asked: the screens wait for it and don't have to be told
    func finish(at moment: Date = Date(), asked: Bool = false) async {
        guard phase == .on, let engine else { return }
        guard let done = engine.end(moment.ms), let run = done["run"] as? [String: Any] else { return drop() }
        let words = engine.words(), way = route, alone = bySelf
        stop()
        let metres = run["m"] as? Double ?? 0, seconds = run["s"] as? Double ?? 0, least = alone ? AutoRecorder.shared.least * 60 : 0
        let began = Date(ms: run["t"] as? Double ?? 0), over = began.addingTimeInterval(run["total"] as? Double ?? 0)
        guard metres >= 30 || seconds >= 60, seconds >= least else { Store.clearEvents(); tell(); return }
        if !alone, speaks { voice.say(words) }
        var item = done
        let beats = await Health.shared.beats(from: began, to: over)
        if !beats.isEmpty { item["beats"] = beats }
        if Store.put(item) { Store.clearEvents() }
        Task { await Health.shared.save(kind: run["type"] as? String ?? "run", from: began, to: over, metres: metres, kcal: run["kcal"] as? Double ?? 0, route: way) }
        if alone { AutoRecorder.shared.announce(run, began: began) }
        tell()
        if !asked { Bridge.shared.send("inbox") }
    }

    /// everything js/live.js shows
    var state: [String: Any] {
        var out: [String: Any] = ["phase": phase.rawValue, "kind": shown, "indoor": indoor, "goal": goal, "trouble": trouble, "away": 0, "awake": true, "strap": Strap.shared.name ?? "", "fix": NSNull(), "st": NSNull()]
        if let fix { out["fix"] = fix }
        if phase == .on, !numbers.isEmpty { var st = numbers; st["line"] = line; out["st"] = st }
        return out
    }
    /// what a recording that started by itself looks like so far: faster than about 8 minutes per km is a run
    private var shown: String { kind != "auto" ? kind : (numbers["avg"] as? Double).map { $0 > 0 && $0 < 490 } == true ? "run" : "walk" }
    private func tell() { Bridge.shared.send("live", state) }

    // MARK: starting and stopping

    private func take(_ options: [String: Any]) {
        kind = options["type"] as? String ?? "run"; indoor = options["indoor"] as? Bool ?? false; goal = options["goal"] ?? NSNull(); speaks = options["say"] as? Bool ?? true
    }
    private func start(_ options: [String: Any], at moment: Date, from heard: [CLLocation]) {
        guard let engine = Engine(options) else { trouble = "none"; tell(); return }
        self.engine = engine; phase = .on; before = []; route = []; line = ""; drawn = .distantPast; ground = nil; rise = nil; fast = nil
        Store.clearEvents(); Store.add(["o", options])
        play(["b", moment.ms])
        heard.forEach(hear)
        sensors(since: moment)
        if !bySelf { live.start(kind: kind, at: moment) }
        tick()
    }
    private func sensors(since moment: Date) {
        if indoor { places.stopUpdatingLocation() } else { look(background: true) }
        began = moment; heard = Date(); asking = false
        if CMPedometer.isStepCountingAvailable() { pedometer.startUpdates(from: moment) { data, _ in self.count(data) } }
        if !indoor, CMAltimeter.isRelativeAltitudeAvailable() {
            altimeter.startRelativeAltitudeUpdates(to: .main) { data, _ in MainActor.assumeIsolated { self.rise = data?.relativeAltitude.doubleValue } }
        }
        startClock()
    }
    private func stop() {
        clock?.invalidate(); clock = nil
        places.stopUpdatingLocation(); places.allowsBackgroundLocationUpdates = false
        pedometer.stopUpdates(); altimeter.stopRelativeAltitudeUpdates(); live.end()
        engine = nil; numbers = [:]; before = []; phase = .off; bySelf = false; goal = NSNull(); fix = nil; trouble = ""
    }
    private func startClock() {
        clock?.invalidate()
        let timer = Timer(timeInterval: 1, repeats: true) { _ in MainActor.assumeIsolated { self.tick() } }
        RunLoop.main.add(timer, forMode: .common); clock = timer
    }

    // MARK: while it runs

    private func play(_ event: [Any]) {
        guard phase == .on, let engine else { return }
        engine.play(event); Store.add(event)
    }
    /// what the step counter says, on a thread of its own
    nonisolated private func count(_ data: CMPedometerData?) {
        let steps = data?.numberOfSteps.doubleValue, metres = data?.distance?.doubleValue
        DispatchQueue.main.async {
            self.asking = false; guard let steps else { return }
            var event: [Any] = ["s", Date().ms, steps]; if let metres { event.append(metres) }
            self.heard = Date(); self.play(event)
        }
    }
    /// Indoors the steps are all there is, and the phone only speaks up about new ones. So when it has been quiet it is asked:
    /// that is how standing still is noticed, and how what happened while the app was asleep comes back
    private func askForSteps(_ now: Date) {
        guard indoor, !asking, now.timeIntervalSince(heard) > 5, CMPedometer.isStepCountingAvailable() else { return }
        asking = true; pedometer.queryPedometerData(from: began, to: now) { data, _ in self.count(data) }
    }
    /// a heart rate from a strap
    func heart(_ bpm: Int) { play(["h", Date().ms, bpm]) }

    private func tick() {
        guard phase == .on, let engine else { return }
        let now = Date()
        numbers = engine.state(now.ms)
        let words = engine.words(); if speaks && !bySelf { voice.say(words) }
        if now.timeIntervalSince(drawn) > 4 { drawn = now; line = engine.drawing(); if !bySelf { live.update(numbers, unit: unit) } }
        tell(); askForSteps(now)
        let still = numbers["still"] as? Double ?? 0, sure = !indoor || now.timeIntervalSince(heard) < 5   // steps that it doesn't know about yet may say otherwise
        if sure, numbers["mode"] as? String == "auto", still > (bySelf ? 300 : 900) { Task { await finish(at: now.addingTimeInterval(-still)) } }
    }
    private var unit: String { UserDefaults.standard.string(forKey: "unit") ?? "km" }

    // MARK: positions

    private func look(background: Bool = false) {
        switch places.authorizationStatus {
        case .notDetermined: places.requestWhenInUseAuthorization()
        case .denied, .restricted: trouble = "denied"
        default:
            if places.accuracyAuthorization == .reducedAccuracy { places.requestTemporaryFullAccuracyAuthorization(withPurposeKey: "Run") }
            places.allowsBackgroundLocationUpdates = background
            places.startUpdatingLocation()
        }
    }
    private func hear(_ place: CLLocation) {
        /* the barometer feels every step of a staircase, and the satellites say how high it all is */
        if ground == nil, place.verticalAccuracy > 0, place.verticalAccuracy < 16, let rise { ground = place.altitude - rise }
        let height: Double? = ground.flatMap { g in rise.map { g + $0 } } ?? (place.verticalAccuracy > 0 ? place.altitude : nil)
        var event: [Any] = ["f", place.timestamp.ms, place.coordinate.latitude, place.coordinate.longitude, place.horizontalAccuracy]
        if let height { event.append(height) } else { event.append(NSNull()) }
        event.append(ground != nil && rise != nil ? 1.0 : place.verticalAccuracy)
        if place.speed >= 0 { event.append(place.speed) } else { event.append(NSNull()) }
        play(event)
        if place.horizontalAccuracy <= 50 { route.append(place) }
    }
    /// Waiting for the start: a walking speed three times in a row, or 25 m away from where it was
    private func setOff(_ place: CLLocation) {
        before.append(place); if before.count > 30 { before.removeFirst() }
        guard place.horizontalAccuracy <= 35, let first = before.first else { return }
        let pace = kind == "walk" ? 0.55 : 0.95, three = before.suffix(3), moving = three.count == 3 && three.allSatisfy { $0.speed > pace }
        guard moving || place.distance(from: first) > max(25, place.horizontalAccuracy * 2) else { return }
        let from = moving ? Array(three) : before
        start(armed, at: from[0].timestamp, from: from)
    }

    // MARK: by itself

    /// from: where the walk is known to have begun, which may be a few minutes ago
    func beginBySelf(since moment: Date, from place: CLLocation?) {
        guard phase == .off else { return }
        bySelf = true; kind = "auto"; indoor = false; speaks = false
        let options: [String: Any] = ["type": "auto", "kg": UserDefaults.standard.object(forKey: "kg") ?? 70, "unit": unit, "autoPause": true, "bySelf": true]
        let first = place.map { CLLocation(coordinate: $0.coordinate, altitude: $0.altitude, horizontalAccuracy: 20, verticalAccuracy: $0.verticalAccuracy, timestamp: moment) }
        start(options, at: moment, from: first.map { [$0] } ?? [])
    }

    // MARK: after the app was closed in the middle of it

    func recover() {
        let events = Store.events()
        guard let options = events.first(where: { $0.first as? String == "o" })?.last as? [String: Any], let engine = Engine(options) else { return Store.clearEvents() }
        var end = 0.0, begin = 0.0
        for event in events where event.count > 1 {
            guard let what = event[0] as? String, what != "o", let t = event[1] as? Double else { continue }
            engine.play(event); end = max(end, t); if what == "b" { begin = t }
        }
        guard end > 0 else { return Store.clearEvents() }
        _ = engine.words()
        self.engine = engine; phase = .on; bySelf = options["bySelf"] as? Bool ?? false; take(options)
        if Date().ms - end > 1_200_000 { Task { await finish(at: Date(ms: end)) } } else { sensors(since: Date(ms: begin)); if !bySelf { live.start(kind: kind, at: Date(ms: begin)) }; tick() }
    }
}

extension Recorder: CLLocationManagerDelegate {
    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        MainActor.assumeIsolated {
            for place in locations where place.horizontalAccuracy >= 0 && abs(place.timestamp.timeIntervalSinceNow) < 30 {
                last = place; trouble = ""
                fix = ["acc": place.horizontalAccuracy, "t": place.timestamp.ms, "at": [place.coordinate.latitude, place.coordinate.longitude]]
                switch phase {
                case .wait: setOff(place)
                case .on:
                    /* a bus or a car: what came before it was the walk */
                    if bySelf, place.speed > 7 {
                        let since = fast ?? place.timestamp; fast = since
                        if place.timestamp.timeIntervalSince(since) > 12 { Task { await finish(at: since) }; return }
                    } else { fast = nil; hear(place) }
                default: break
                }
            }
            if phase != .on { tell() }
        }
    }
    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        MainActor.assumeIsolated {
            if (error as? CLError)?.code == .denied { trouble = "denied" } else if fix == nil { trouble = "none" }
            tell()
        }
    }
    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        MainActor.assumeIsolated {
            if phase != .off, !indoor { look(background: phase != .ready) }
            tell(); Bridge.shared.send("can", Bridge.shared.can)
        }
    }
}

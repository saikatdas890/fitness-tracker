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
    private let altimeter = CMAltimeter()
    var counter: StepCounter = PhoneSteps()
    private var ground: Double?, rise: Double?         // height at the start, and how much the barometer says it has changed
    private var began = Date(), known = Date()         // steps: counted since when, and up to when
    private var asking: Task<Void, Never>?, late = false   // the step counter has been asked; it has a longer time than a moment to tell about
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
            if !counter.works { trouble = "steps" }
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
    func pause() async { let moment = Date(); await caughtUp(); play(["p", moment.ms]); tick() }
    func resume() { play(["r", Date().ms]); tick() }
    func drop() { stop(); Store.clearEvents(); tell() }

    /// asked: the screens wait for it and don't have to be told
    func finish(asked: Bool = false) async { let moment = Date(); await caughtUp(); await end(at: moment, asked: asked) }
    /// Ends the recording and leaves it for the screens to pick up. Returns once it is on disk
    func end(at moment: Date, asked: Bool = false) async {
        guard phase == .on, let engine else { return }
        guard let done = engine.end(moment.ms), let run = done["run"] as? [String: Any] else { return drop() }
        let words = late ? [] : engine.words(), way = route, alone = bySelf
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
    /// known: up to when the steps have been counted already
    private func sensors(since moment: Date, known: Date? = nil) {
        if indoor { places.stopUpdatingLocation() } else { look(background: true) }
        began = moment; self.known = known ?? moment
        if counter.works {
            counter.follow(from: moment) { news in
                let now = Date(); if self.onFoot, self.asking != nil || now.timeIntervalSince(self.known) > 60 { self.askForSteps(now) } else { self.count(news, at: now) }
            }
        }
        if !indoor, CMAltimeter.isRelativeAltitudeAvailable() {
            altimeter.startRelativeAltitudeUpdates(to: .main) { data, _ in MainActor.assumeIsolated { self.rise = data?.relativeAltitude.doubleValue } }
        }
        startClock()
    }
    private func stop() {
        clock?.invalidate(); clock = nil
        places.stopUpdatingLocation(); places.allowsBackgroundLocationUpdates = false
        asking?.cancel(); asking = nil; late = false; counter.stop(); altimeter.stopRelativeAltitudeUpdates(); live.end()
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
    private func count(_ news: Steps, at moment: Date) {
        var event: [Any] = ["s", moment.ms, news.count]; if let metres = news.metres { event.append(metres) }
        known = max(known, moment); play(event)
    }
    /// the steps give the distance: indoors, and outdoors while the position is missing or too rough
    private var onFoot: Bool { indoor || numbers["feet"] as? Bool == true }
    /// Then the steps are all there is, and the phone only speaks up about new ones. So when it has been quiet it is asked, and that is how standing still is noticed.
    /// After a while with the phone locked, when iOS had put this app to sleep or closed it, it tells what happened in pieces of 20 seconds.
    private func askForSteps(_ now: Date) {
        let quiet = now.timeIntervalSince(known), from = known, pieces = quiet > 60 ? min(Int(quiet / 20), 1080) : 1
        guard onFoot, asking == nil, quiet > 5, counter.works else { return }
        late = pieces > 1
        asking = Task {
            for i in 1...pieces {
                let until = from.addingTimeInterval(quiet * Double(i) / Double(pieces))
                let news = await counter.steps(from: began, to: until)
                guard !Task.isCancelled else { return }
                guard let news else { break }
                count(news, at: until)
                if late, let st = engine?.state(until.ms), let still = standing(st, over: 900) { Task { await end(at: until.addingTimeInterval(-still)) }; return }   // it was over long ago
            }
            if late { _ = engine?.words() }   // nobody wants to hear the last hour at once
            asking = nil; late = false
        }
    }
    /// before anything that ends or interrupts it: the steps up to now
    private func caughtUp() async {
        guard phase == .on, onFoot else { return }
        askForSteps(Date()); await asking?.value
    }
    /// a heart rate from a strap
    func heart(_ bpm: Int) { play(["h", Date().ms, bpm]) }

    private func tick() {
        guard phase == .on, let engine else { return }
        let now = Date()
        numbers = engine.state(now.ms)
        if !late { let words = engine.words(); if speaks && !bySelf { voice.say(words) } }
        if now.timeIntervalSince(drawn) > 4 { drawn = now; line = engine.drawing(); if !bySelf { live.update(numbers, unit: unit) } }
        tell(); askForSteps(now)
        let sure = !onFoot || (asking == nil && now.timeIntervalSince(known) < 8)   // steps that it doesn't know about yet may say otherwise
        if sure, let still = standing(numbers, over: bySelf ? 300 : 900) { Task { await end(at: now.addingTimeInterval(-still)) } }
    }
    /// how long someone has been standing, if that is longer than so many seconds
    private func standing(_ st: [String: Any], over limit: Double) -> Double? {
        guard st["mode"] as? String == "auto", let still = st["still"] as? Double, still > limit else { return nil }
        return still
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
        /* after 20 minutes it is over, except indoors, where the phone still knows about the steps in between, and when they ended */
        if Date().ms - end > 1_200_000, !(indoor && counter.works && options["autoPause"] as? Bool != false) { let over = Date(ms: end); Task { await self.end(at: over) }; return }
        sensors(since: Date(ms: begin), known: Date(ms: end)); if !bySelf { live.start(kind: kind, at: Date(ms: begin)) }; tick()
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
                        if place.timestamp.timeIntervalSince(since) > 12 { Task { await end(at: since) }; return }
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

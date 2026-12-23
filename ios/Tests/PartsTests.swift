import XCTest
@testable import FitnessTracker

/// The parts that work without a screen
final class PartsTests: XCTestCase {
    private let day = Date(timeIntervalSince1970: 1_766_112_300)
    private func seen(_ list: [(Double, OnFoot.Kind)]) -> [OnFoot.Seen] { list.map { .init(start: day.addingTimeInterval($0.0 * 60), kind: $0.1, sure: true) } }

    func testWalksAreFoundInWhatTheMotionChipSaw() {
        let end = day.addingTimeInterval(100 * 60)
        let one = OnFoot.spans(seen([(0, .other), (10, .walk), (18, .other), (20, .walk), (40, .other), (60, .ride), (80, .run), (95, .other)]), until: end)
        XCTAssertEqual(one.count, 2)
        XCTAssertEqual(one[0].start, day.addingTimeInterval(600)); XCTAssertEqual(one[0].end, day.addingTimeInterval(2400)); XCTAssertEqual(one[0].moving, 28 * 60, "the crossing in between is not walking"); XCTAssertFalse(one[0].running)
        XCTAssertTrue(one[1].running); XCTAssertEqual(one[1].moving, 900)
        XCTAssertEqual(OnFoot.spans(seen([(0, .walk), (5, .ride), (6, .walk), (10, .other)]), until: end).count, 2, "a ride ends a walk")
        XCTAssertEqual(OnFoot.spans(seen([(0, .walk), (5, .other), (9, .walk), (12, .other)]), until: end).count, 2, "so does a rest of more than three minutes")
        XCTAssertTrue(OnFoot.spans([], until: end).isEmpty)
    }
    func testItKnowsSinceWhenSomeoneWalks() {
        let now = day.addingTimeInterval(20 * 60)
        XCTAssertEqual(OnFoot.since(seen([(0, .other), (15, .walk)]), now: now), day.addingTimeInterval(900))
        XCTAssertNil(OnFoot.since(seen([(0, .other), (19.5, .walk)]), now: now), "half a minute is not a walk")
        XCTAssertNil(OnFoot.since(seen([(0, .walk), (15, .other)]), now: now)); XCTAssertNil(OnFoot.since(seen([(0, .walk), (10, .ride)]), now: now))
    }
    func testHeartRatePackets() {
        XCTAssertEqual(Strap.read(Data([0x06, 0x48])), 72); XCTAssertEqual(Strap.read(Data([0x01, 0x2C, 0x01])), 300); XCTAssertEqual(Strap.read(Data([0x16, 0x99, 0x10, 0x02])), 153); XCTAssertNil(Strap.read(Data([0x00]))); XCTAssertNil(Strap.read(Data([0x01, 0x20])))
    }

    @MainActor func testTheEngineMeasuresARun() throws {
        let engine = try XCTUnwrap(Engine(["type": "run", "kg": 70, "unit": "km", "autoPause": true, "goal": NSNull(), "indoor": false]))
        let t0 = day.ms; engine.play(["b", t0])
        for i in 0..<700 { engine.play(["f", t0 + Double(i) * 1000, 12.9763 + Double(i) * 3 / 111195, 77.5929, 5, 905 + Double(i) / 50, 1, 3.0]); if i % 5 == 0 { engine.play(["h", t0 + Double(i) * 1000, 150]) } }
        let now = engine.state(t0 + 700_000)
        XCTAssertEqual(now["m"] as? Double ?? 0, 2097, accuracy: 25); XCTAssertEqual(now["s"] as? Double ?? 0, 700, accuracy: 1); XCTAssertEqual(now["hr"] as? Int, 150); XCTAssertEqual(now["up"] as? Double ?? 0, 13, accuracy: 3)
        XCTAssertEqual(engine.words().first, "Run started."); XCTAssertFalse(engine.drawing().isEmpty)
        let done = try XCTUnwrap(engine.end(t0 + 700_000)), run = try XCTUnwrap(done["run"] as? [String: Any]), track = try XCTUnwrap(done["track"] as? [String: Any])
        XCTAssertEqual(run["type"] as? String, "run"); XCTAssertGreaterThan(track["n"] as? Int ?? 0, 600); XCTAssertEqual((run["splits"] as? [Any])?.count, 3)
        XCTAssertTrue(JSONSerialization.isValidJSONObject(done))
    }
    /// it once drew for ever after 30 stops, and began to again each time the app was opened
    @MainActor func testAWalkWithManyStops() throws {
        let engine = try XCTUnwrap(Engine(["type": "walk", "kg": 70, "unit": "km", "autoPause": true])); var t = day.ms, north = 0.0; engine.play(["b", t])
        for _ in 0..<45 { for i in 0..<65 { let v = i < 40 ? 1.4 : 0.0; t += 1000; north += v; engine.play(["f", t, 12.9763 + north / 111195, 77.5929 + sin(north / 90) * 0.0004, 5, 905, 3, v]) } }
        let began = Date(), line = engine.drawing(), run = try XCTUnwrap(engine.end(t)?["run"] as? [String: Any]); XCTAssertLessThan(Date().timeIntervalSince(began), 5); XCTAssertGreaterThan(line.count, 20); XCTAssertEqual(run["m"] as? Double ?? 0, 2520, accuracy: 120)
    }
    @MainActor func testStepsGiveTheDistanceIndoors() throws {
        let engine = try XCTUnwrap(Engine(["type": "walk", "kg": 70, "indoor": true])); let t0 = day.ms; engine.play(["b", t0])
        for i in 1...100 { engine.play(["s", t0 + Double(i) * 3000, Double(i) * 5, Double(i) * 3.6]) }
        XCTAssertEqual(engine.state(t0 + 300_000)["m"] as? Double ?? 0, 360, accuracy: 5)
    }

    /// in a building the position is a guess from the wifi around, and the steps give the distance
    @MainActor func testStepsTakeOverWhereThePositionIsWeak() throws {
        let engine = try XCTUnwrap(Engine(["type": "walk", "kg": 70, "unit": "km", "autoPause": true, "indoor": false])); let t0 = day.ms; engine.play(["b", t0])
        for i in stride(from: 3, through: 300, by: 3) {
            let t = t0 + Double(i) * 1000; engine.play(["f", t, 12.9763 + Double(i % 7) * 0.0001, 77.5929, 48, 905, 12, NSNull()]); if i > 4 { engine.play(["s", t, (Double(i) * 1.7).rounded(.down), Double(i) * 1.2]) }
        }
        var now = engine.state(t0 + 300_000); XCTAssertEqual(now["m"] as? Double ?? 0, 360, accuracy: 6); XCTAssertEqual(now["feet"] as? Bool, true); XCTAssertEqual(now["mode"] as? String, "on")
        for i in 1...4 { engine.play(["s", t0 + 300_000 + Double(i) * 5000, 510, 360]) }
        now = engine.state(t0 + 320_000); XCTAssertEqual(now["mode"] as? String, "auto", "asked again and again without new steps, it knows that nobody walks"); XCTAssertEqual(now["m"] as? Double ?? 0, 360, accuracy: 6)
    }

    /// a step counter that remembers 2.7 steps and metres a second, during the given seconds since it began
    @MainActor private final class Treadmill: StepCounter {
        let began: Date, runs: [ClosedRange<Double>], works = true
        init(_ began: Date, _ runs: [ClosedRange<Double>]) { self.began = began; self.runs = runs }
        func follow(from moment: Date, _ news: @escaping @MainActor (Steps) -> Void) {}
        func stop() {}
        func steps(from: Date, to: Date) async -> Steps? {
            let t = to.timeIntervalSince(began), n = runs.reduce(0) { $0 + max(0, min(t, $1.upperBound) - $1.lowerBound) } * 2.7
            return Steps(count: n.rounded(.down), metres: n)
        }
    }
    /// what is on disk when iOS closed the app a minute into an indoor run, and what comes of it
    @MainActor private func reopened(after seconds: Double, _ runs: [ClosedRange<Double>]) async -> Recorder {
        let recorder = Recorder.shared, began = Date().addingTimeInterval(-seconds); Bridge.shared.page = nil   // or the screens would take the run away
        for item in Store.inbox() { Store.taken(item["file"] as? String ?? "") }
        recorder.counter = Treadmill(began, runs); Store.clearEvents()
        Store.add(["o", ["type": "run", "kg": 70, "unit": "km", "autoPause": true, "indoor": true, "goal": NSNull(), "say": false]]); Store.add(["b", began.ms]); Store.add(["s", began.ms + 60_000, 162.0, 162.0])
        recorder.recover(); try? await Task.sleep(for: .seconds(3)); return recorder
    }
    @MainActor func testAnIndoorRunThatEndedWhileTheAppWasClosed() async throws {
        let recorder = await reopened(after: 4000, [0...1800, 3900...3960]); XCTAssertEqual(recorder.phase, .off, "it ended by itself")
        let run = try XCTUnwrap(Store.inbox().first?["run"] as? [String: Any])
        XCTAssertEqual(run["s"] as? Double ?? 0, 1800, accuracy: 30); XCTAssertEqual(run["total"] as? Double ?? 0, 1800, accuracy: 30, "and not when the app was opened"); XCTAssertEqual(run["m"] as? Double ?? 0, 4860, accuracy: 60); XCTAssertEqual((run["splits"] as? [Any])?.count, 5)
    }
    @MainActor func testAnIndoorRunThatIsStillGoing() async throws {
        let recorder = await reopened(after: 3600, [0...1200, 1500...4000]); XCTAssertEqual(recorder.phase, .on)
        let now = try XCTUnwrap(recorder.state["st"] as? [String: Any]); XCTAssertEqual(now["mode"] as? String, "on"); XCTAssertEqual(now["s"] as? Double ?? 0, 3300, accuracy: 30, "the break doesn't count"); XCTAssertEqual(now["m"] as? Double ?? 0, 8910, accuracy: 80)
        await recorder.finish(); let run = try XCTUnwrap(Store.inbox().first?["run"] as? [String: Any]); XCTAssertEqual(run["total"] as? Double ?? 0, 3603, accuracy: 10); XCTAssertEqual(run["s"] as? Double ?? 0, 3303, accuracy: 30)
    }

    func testRecordingsWaitUntilTheyAreTaken() throws {
        for item in Store.inbox() { Store.taken(item["file"] as? String ?? "") }
        XCTAssertTrue(Store.put(["run": ["m": 1000], "track": NSNull()])); XCTAssertFalse(Store.put(["bad": day]))
        let one = try XCTUnwrap(Store.inbox().first); XCTAssertEqual((one["run"] as? [String: Any])?["m"] as? Int, 1000)
        Store.taken(try XCTUnwrap(one["file"] as? String)); XCTAssertTrue(Store.inbox().isEmpty)
    }
    func testTheRecordingInProgressSurvives() {
        Store.clearEvents(); Store.add(["o", ["type": "run"]]); Store.add(["b", 1.0]); Store.add(["f", 2.0, 12.9, 77.5, 5, NSNull(), 1, 3.0])
        let back = Store.events(); XCTAssertEqual(back.count, 3); XCTAssertEqual(back[2].first as? String, "f"); XCTAssertTrue(back[2][5] is NSNull); Store.clearEvents(); XCTAssertTrue(Store.events().isEmpty)
    }
    func testOnlyRecordingsCanBeTakenAway() {
        for item in Store.inbox() { Store.taken(item["file"] as? String ?? "") }
        XCTAssertTrue(Store.put(["run": ["m": 1000]]))
        for name in ["", ".", "..", "../current.jsonl", "../../Preferences", "1-0001.json/..", "x.json"] { Store.taken(name) }
        XCTAssertEqual(Store.inbox().count, 1)
    }
    func testNumbersThatAreNone() {
        Store.clearEvents(); Store.add(["f", 1.0, Double.nan]); Store.add(["f", 1.0, Double.infinity]); XCTAssertTrue(Store.events().isEmpty); XCTAssertNil(Engine(["kg": Double.nan]))
    }
    func testKeysAreInTheKeychain() throws {
        Vault.clear(); XCTAssertNil(Vault.read("claude"))
        try Vault.keep("claude", "sk-ant-not-a-real-key"); XCTAssertEqual(Vault.read("claude"), "sk-ant-not-a-real-key"); XCTAssertNil(Vault.read("gemini"))
        try Vault.keep("claude", "another"); XCTAssertEqual(Vault.read("claude"), "another")
        XCTAssertThrowsError(try Vault.keep("password", "x")); XCTAssertNil(Vault.read("password"))
        UserDefaults.standard.set(true, forKey: "opened"); Vault.forgetEarlierOwner(); XCTAssertEqual(Vault.read("claude"), "another")
        UserDefaults.standard.removeObject(forKey: "opened"); Vault.forgetEarlierOwner(); XCTAssertNil(Vault.read("claude"), "from before the app was deleted")
    }
    func testDeletingEverything() throws {
        XCTAssertTrue(Store.put(["run": ["m": 1000]])); Store.add(["b", 1.0]); try Store.backUp("{}"); XCTAssertFalse(Store.backups().isEmpty)
        try Store.wipe(); XCTAssertTrue(Store.inbox().isEmpty); XCTAssertTrue(Store.events().isEmpty); XCTAssertTrue(Store.backups().isEmpty); try Store.wipe()
        XCTAssertTrue(Store.put(["run": ["m": 1]]), "and it goes on working"); XCTAssertEqual(Store.inbox().count, 1); try Store.wipe()
    }
    @MainActor func testOnlyItsOwnPagesAreOpened() {
        for good in ["app://localhost/index.html", "app://localhost/js/app.js", "app://localhost/#today"] { XCTAssertTrue(Files.own(URL(string: good)!), good) }
        for bad in ["app://elsewhere/index.html", "https://localhost/", "blob:app://localhost/1", "about:blank", "file:///etc/hosts", "data:text/html,x"] { XCTAssertFalse(Files.own(URL(string: bad)!), bad) }
    }
    @MainActor func testClock() { XCTAssertEqual(LiveCard.clock(65), "1:05"); XCTAssertEqual(LiveCard.clock(3725), "1:02:05") }
}

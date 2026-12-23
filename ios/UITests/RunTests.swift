import XCTest

/// Uses the app in the simulator the way a person would, with a position that moves (see ios/test.sh)
final class RunTests: XCTestCase {
    private let app = XCUIApplication(), board = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    private var page: XCUIElement { app.webViews.firstMatch }
    override func setUp() { continueAfterFailure = true }

    private func shot(_ name: String) { let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot()); picture.name = name; picture.lifetime = .keepAlways; add(picture) }
    private func note(_ name: String, _ text: String) { let words = XCTAttachment(string: text); words.name = name; words.lifetime = .keepAlways; add(words) }
    @discardableResult private func tap(_ label: String, wait: TimeInterval = 12) -> Bool {
        let until = Date().addingTimeInterval(wait)
        repeat {
            for kind in [page.buttons, page.links, page.staticTexts, page.otherElements] { let it = kind[label].firstMatch; if it.exists, it.isHittable { it.tap(); return true } }
            usleep(300_000)
        } while Date() < until
        XCTFail("no “\(label)” to tap"); shot("missing \(label)"); return false
    }
    private func allow() { for label in ["Allow While Using App", "Allow Once", "Change to Always Allow", "Allow", "OK"] { let it = board.buttons[label]; if it.exists { it.tap(); sleep(1) } } }
    private func words() -> String { page.staticTexts.allElementsBoundByIndex.prefix(90).map(\.label).joined(separator: " | ") }
    /// the distance on the recording screen, in km
    private func far() -> Double { page.staticTexts.allElementsBoundByIndex.lazy.compactMap { Double($0.label) }.first { _ in true } ?? -1 }
    /* the simulator takes minutes to paint a map, so only the last test asks for one */
    private static let noMap = "HTMLCanvasElement.prototype.getContext = (get => function (kind, ...more) { return kind.startsWith('webgl') ? null : get.call(this, kind, ...more); })(HTMLCanvasElement.prototype.getContext);"
    private func open(_ more: [String] = ["-reset"], script: String = RunTests.noMap) { app.launchArguments = more; app.launchEnvironment["SCRIPT"] = script; app.launch(); if more.contains("-reset"), page.buttons["Continue"].waitForExistence(timeout: 30) { sleep(1); shot("01 welcome"); tap("Continue"); tap("Skip for now"); sleep(1) } }

    func test1Run() {
        open(); shot("02 today"); tap("Activity"); sleep(1); shot("03 activity")
        tap("Start a run"); sleep(2); allow(); sleep(4); shot("04 get ready")
        tap("Start"); sleep(3); allow(); sleep(20); shot("05 recording"); let one = far(); note("05 words", words()); XCTAssertGreaterThan(one, 0.02, "it moves")
        XCUIDevice.shared.press(.home); sleep(25); shot("06 home screen")
        XCUIDevice.shared.perform(NSSelectorFromString("pressLockButton")); sleep(3); XCUIDevice.shared.perform(NSSelectorFromString("pressLockButton")); sleep(4); shot("07 lock screen"); sleep(40); shot("08 lock screen later")
        XCUIDevice.shared.press(.home); sleep(1); board.swipeUp(); sleep(1)
        app.activate(); sleep(4); shot("09 back"); let two = far(); note("09 words", words()); XCTAssertGreaterThan(two, one + 0.12, "it went on in the background: \(one) -> \(two)")
        tap("Pause"); sleep(1); shot("10 paused"); let three = far(); sleep(4); XCTAssertEqual(far(), three, accuracy: 0.011, "nothing is counted during a pause"); tap("Finish"); sleep(9); shot("11 the run"); note("11 words", words())
        page.swipeUp(); sleep(2); shot("12 the run below"); page.swipeDown(); sleep(1); tap("Done"); sleep(2); shot("14 activity"); note("14 words", words())
        app.terminate(); open([]); sleep(5); tap("Activity"); sleep(2); shot("15 after a restart"); XCTAssertTrue(words().contains(" run"), "it is still there: \(words())")
    }
    func test2ClosedInTheMiddle() {
        open(); tap("Activity"); tap("Start a walk"); sleep(2); allow(); sleep(2); tap("Start"); sleep(20)
        app.terminate(); sleep(8); open([]); sleep(8); shot("20 after it was closed"); let one = far(); note("20 words", words()); sleep(15); let two = far(); XCTAssertGreaterThan(two, one, "it goes on: \(one) -> \(two)")
        tap("Pause"); tap("Finish"); sleep(4); shot("21 finished")
    }
    func test3BySelf() {
        open(["-reset", "-alone"]); tap("Activity"); sleep(6); shot("22 a walk nobody started"); note("22 words", words()); sleep(45); shot("23 it is over"); note("23 words", words())
        page.swipeUp(); sleep(1); shot("24 and saved"); XCTAssertTrue(words().contains("min"), words())
    }
    func test4Health() {
        open(); tap("Settings"); sleep(1); shot("30 settings"); tap("Runs and walks"); sleep(2); shot("31 runs and walks")
        let health = page.switches["Apple Health"]
        if health.waitForExistence(timeout: 5) { health.tap(); sleep(6); shot("32 health"); let all = app.descendants(matching: .any)["Turn On All"].firstMatch; if all.exists { all.tap(); sleep(1); app.buttons["Allow"].firstMatch.tap() }; sleep(4); shot("33 health allowed") }
        XCTAssertEqual(health.value as? String, "1"); tap("Done"); tap("Done"); sleep(1); tap("Activity"); tap("Start a run"); sleep(2); allow(); sleep(2); tap("Start"); sleep(65); tap("Pause"); tap("Finish"); sleep(6); shot("34 saved to health"); tap("Done")
    }
    func test5Meals() {
        open(); tap("Add a meal"); sleep(2); shot("40 add a meal"); tap("Describe"); sleep(1); page.textViews.firstMatch.tap(); page.textViews.firstMatch.typeText("2 idli and sambar"); sleep(1); shot("41 describe"); tap("Find foods"); sleep(3); shot("42 found"); note("42 words", words()); XCTAssertTrue(words().contains("Sambar"), words())
        app.terminate(); open([]); sleep(3); tap("Activity"); sleep(1); let heart = page.buttons.matching(NSPredicate(format: "label CONTAINS 'Measure'")).firstMatch; if heart.waitForExistence(timeout: 8) { heart.tap() }; sleep(3); allow(); shot("43 pulse"); note("43 words", words())
    }
    func test6Map() {
        let since = "const t0 = performance.now(), after = () => Math.round(performance.now() - t0) + ' ms'; new MutationObserver(() => { for (const [k, q] of [['canvas', '.map-box canvas'], ['painted', '.map-box.there']]) if (!window['saw' + k] && document.querySelector(q)) { window['saw' + k] = 1; console.warn('map:', k, after()); } }).observe(document, { subtree: true, childList: true, attributes: true });"
        open(script: since); tap("Activity"); sleep(1); page.swipeUp(); sleep(1); tap("See an example"); sleep(2); page.swipeDown(); sleep(1); let run = page.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Morning run'")).firstMatch
        if run.waitForExistence(timeout: 8) { run.tap() }; sleep(5); shot("60 before the map"); sleep(45); shot("61 with the map"); tap("Open the map"); sleep(30); shot("62 large map")
    }
}

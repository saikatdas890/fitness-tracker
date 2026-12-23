import CoreMotion

/// Steps since some moment, and how far they went if the phone knows
struct Steps { var count: Double, metres: Double? }

/// The phone's step counter. The tests put one of their own in its place, because the simulator has none.
@MainActor
protocol StepCounter: AnyObject {
    var works: Bool { get }
    /// tells about new steps as they come, until it is stopped
    func follow(from moment: Date, _ news: @escaping @MainActor (Steps) -> Void)
    /// steps between two moments, up to seven days ago
    func steps(from: Date, to: Date) async -> Steps?
    func stop()
}

final class PhoneSteps: StepCounter {
    private let chip = CMPedometer()
    var works: Bool { CMPedometer.isStepCountingAvailable() && ![.denied, .restricted].contains(CMPedometer.authorizationStatus()) }

    func follow(from moment: Date, _ news: @escaping @MainActor (Steps) -> Void) {
        chip.startUpdates(from: moment) { data, _ in
            guard let steps = Steps(data) else { return }
            DispatchQueue.main.async { MainActor.assumeIsolated { news(steps) } }
        }
    }
    func steps(from: Date, to: Date) async -> Steps? {
        await withCheckedContinuation { done in chip.queryPedometerData(from: from, to: to) { data, _ in done.resume(returning: Steps(data)) } }
    }
    func stop() { chip.stopUpdates() }
}
private extension Steps {
    init?(_ data: CMPedometerData?) { guard let data else { return nil }; self.init(count: data.numberOfSteps.doubleValue, metres: data.distance?.doubleValue) }
}

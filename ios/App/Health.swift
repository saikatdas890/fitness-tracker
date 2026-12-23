import CoreLocation
import HealthKit

/// Apple Health, in both directions: workouts, steps and heart rates come in, what is recorded here goes out. Only when it is turned on.
@MainActor
final class Health {
    static let shared = Health()
    private let store = HKHealthStore(), keep = UserDefaults.standard
    private let reads: Set<HKObjectType> = [.workoutType(), HKSeriesType.workoutRoute(), HKQuantityType(.heartRate), HKQuantityType(.restingHeartRate), HKQuantityType(.stepCount), HKQuantityType(.distanceWalkingRunning), HKQuantityType(.activeEnergyBurned)]
    private let writes: Set<HKSampleType> = [.workoutType(), HKSeriesType.workoutRoute(), HKQuantityType(.distanceWalkingRunning), HKQuantityType(.activeEnergyBurned)]
    private let beat = HKUnit.count().unitDivided(by: .minute())
    private var busy = false

    var on: Bool { HKHealthStore.isHealthDataAvailable() && keep.bool(forKey: "health") }

    func turn(_ on: Bool) async throws {
        if on {
            guard HKHealthStore.isHealthDataAvailable() else { throw Trouble("Apple Health isn’t available on this device.") }
            try await store.requestAuthorization(toShare: writes, read: reads)
        }
        keep.set(on, forKey: "health")
        if on { Task { await sync() } }
    }

    // MARK: in

    /// What is new since the last time: workouts from the watch and other apps, and steps and the heart rate at rest for each day
    func sync() async {
        guard on, !busy else { return }
        busy = true; defer { busy = false }
        do { let list = try await days(); if !list.isEmpty { Bridge.shared.send("days", list) } } catch { note("days: \(error.localizedDescription)") }
        do { if try await workouts() { Bridge.shared.send("inbox") } } catch { note("workouts: \(error.localizedDescription)") }
    }

    private func days() async throws -> [[String: Any]] {
        let calendar = Calendar.current, today = calendar.startOfDay(for: Date()), from = calendar.date(byAdding: .day, value: -30, to: today)!, span = HKQuery.predicateForSamples(withStart: from, end: nil)
        let steps = try await HKStatisticsCollectionQueryDescriptor(predicate: .quantitySample(type: HKQuantityType(.stepCount), predicate: span), options: .cumulativeSum, anchorDate: today, intervalComponents: DateComponents(day: 1)).result(for: store)
        let rest = try await HKStatisticsCollectionQueryDescriptor(predicate: .quantitySample(type: HKQuantityType(.restingHeartRate), predicate: span), options: .discreteAverage, anchorDate: today, intervalComponents: DateComponents(day: 1)).result(for: store)
        var out: [[String: Any]] = []; let name = DateFormatter(); name.locale = Locale(identifier: "en_US_POSIX"); name.dateFormat = "yyyy-MM-dd"
        for i in 0...30 {
            guard let day = calendar.date(byAdding: .day, value: i, to: from) else { continue }
            var one: [String: Any] = [:]
            if let n = steps.statistics(for: day)?.sumQuantity()?.doubleValue(for: .count()), n > 0 { one["steps"] = n.rounded() }
            if let n = rest.statistics(for: day)?.averageQuantity()?.doubleValue(for: beat), n > 0 { one["rest"] = n.rounded() }
            if !one.isEmpty { one["d"] = name.string(from: day); out.append(one) }
        }
        return out
    }

    private func workouts() async throws -> Bool {
        var seen = Set(keep.stringArray(forKey: "seen") ?? [])
        let since = keep.object(forKey: "synced") as? Date ?? Date().addingTimeInterval(-365 * 86400), now = Date()
        let span = HKQuery.predicateForSamples(withStart: since.addingTimeInterval(-3 * 86400), end: nil), others = NSCompoundPredicate(notPredicateWithSubpredicate: HKQuery.predicateForObjects(from: HKSource.default()))
        let list = try await HKSampleQueryDescriptor(predicates: [.workout(NSCompoundPredicate(andPredicateWithSubpredicates: [span, others]))], sortDescriptors: [SortDescriptor(\.startDate)]).result(for: store)
        var found = false
        for workout in list where !seen.contains(workout.uuid.uuidString) {
            let type: String
            switch workout.workoutActivityType { case .running: type = "run"; case .walking, .hiking: type = "walk"; default: continue }
            let id = workout.uuid.uuidString, begin = workout.startDate, end = workout.endDate
            var one: [String: Any] = ["ext": id, "type": type, "t": begin.ms, "s": workout.duration.rounded(), "total": end.timeIntervalSince(begin).rounded()]
            one["m"] = workout.statistics(for: HKQuantityType(.distanceWalkingRunning))?.sumQuantity()?.doubleValue(for: .meter()) ?? 0
            one["kcal"] = workout.statistics(for: HKQuantityType(.activeEnergyBurned))?.sumQuantity()?.doubleValue(for: .kilocalorie()) ?? 0
            one["steps"] = workout.statistics(for: HKQuantityType(.stepCount))?.sumQuantity()?.doubleValue(for: .count()) ?? 0
            one["beats"] = await beats(from: begin, to: end)
            one["rows"] = (try? await way(of: workout)) ?? []
            if one["m"] as? Double ?? 0 > 0 || !(one["rows"] as? [Any] ?? []).isEmpty, Store.put(["health": one]) { found = true }
            seen.insert(id)
        }
        keep.set(Array(seen.suffix(3000)), forKey: "seen"); keep.set(now, forKey: "synced")
        return found
    }
    /// [[ms, latitude, longitude, height, accuracy, speed]]
    private func way(of workout: HKWorkout) async throws -> [[Double]] {
        let routes = try await HKSampleQueryDescriptor(predicates: [.workoutRoute(HKQuery.predicateForObjects(from: workout))], sortDescriptors: [SortDescriptor(\.startDate)]).result(for: store)
        var out: [[Double]] = []
        for route in routes { for try await p in HKWorkoutRouteQueryDescriptor(route).results(for: store) { out.append([p.timestamp.ms, p.coordinate.latitude, p.coordinate.longitude, p.altitude, max(p.horizontalAccuracy, 3), p.speed]) } }
        return out
    }
    /// [[ms, beats a minute]] that a watch or another device measured in that time
    func beats(from: Date, to: Date) async -> [[Double]] {
        guard on else { return [] }
        let query = HKSampleQueryDescriptor(predicates: [.quantitySample(type: HKQuantityType(.heartRate), predicate: HKQuery.predicateForSamples(withStart: from.addingTimeInterval(-60), end: to.addingTimeInterval(60)))], sortDescriptors: [SortDescriptor(\.startDate)], limit: 20000)
        return ((try? await query.result(for: store)) ?? []).map { [$0.startDate.ms, $0.quantity.doubleValue(for: beat)] }
    }

    // MARK: out

    func save(kind: String, from: Date, to: Date, metres: Double, kcal: Double, route: [CLLocation]) async {
        guard on, store.authorizationStatus(for: .workoutType()) == .sharingAuthorized, to > from else { return }
        let what = HKWorkoutConfiguration(); what.activityType = kind == "walk" ? .walking : .running; what.locationType = route.isEmpty ? .indoor : .outdoor
        let builder = HKWorkoutBuilder(healthStore: store, configuration: what, device: .local())
        do {
            try await builder.beginCollection(at: from)
            var samples: [HKSample] = []
            if metres > 0, store.authorizationStatus(for: HKQuantityType(.distanceWalkingRunning)) == .sharingAuthorized { samples.append(HKQuantitySample(type: HKQuantityType(.distanceWalkingRunning), quantity: HKQuantity(unit: .meter(), doubleValue: metres), start: from, end: to)) }
            if kcal > 0, store.authorizationStatus(for: HKQuantityType(.activeEnergyBurned)) == .sharingAuthorized { samples.append(HKQuantitySample(type: HKQuantityType(.activeEnergyBurned), quantity: HKQuantity(unit: .kilocalorie(), doubleValue: kcal), start: from, end: to)) }
            if !samples.isEmpty { try await builder.addSamples(samples) }
            try await builder.endCollection(at: to)
            guard let workout = try await builder.finishWorkout(), route.count > 1, store.authorizationStatus(for: HKSeriesType.workoutRoute()) == .sharingAuthorized else { return }
            let line = HKWorkoutRouteBuilder(healthStore: store, device: .local())
            try await line.insertRouteData(route)
            try await line.finishRoute(with: workout, metadata: nil)
        } catch { note("health: \(error.localizedDescription)") }
    }
}

struct Trouble: LocalizedError { let text: String; init(_ text: String) { self.text = text }; var errorDescription: String? { text } }

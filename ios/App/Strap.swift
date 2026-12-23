import CoreBluetooth
import Foundation

/// A heart rate strap or band, or a watch that shares its heart rate over Bluetooth. Once chosen it connects by itself whenever it is near.
@MainActor
final class Strap: NSObject {
    static let shared = Strap()
    private let service = CBUUID(string: "180D"), rate = CBUUID(string: "2A37"), keep = UserDefaults.standard
    private var radio: CBCentralManager?, mine: CBPeripheral?, found: [UUID: CBPeripheral] = [:], looking = false
    private var powered: [CheckedContinuation<Void, Never>] = []

    var name: String? { keep.string(forKey: "strapName") }
    private var id: UUID? { keep.string(forKey: "strap").flatMap(UUID.init) }

    /// Bluetooth is only touched, and asked for, once there is a strap or someone looks for one
    func start() { if id != nil, radio == nil { radio = CBCentralManager(delegate: self, queue: .main) } else { connect() } }

    /// those that are awake and near: [{ id, name }]
    func scan() async throws -> [[String: Any]] {
        if radio == nil { radio = CBCentralManager(delegate: self, queue: .main) }
        if radio?.state == .unknown || radio?.state == .resetting { await withCheckedContinuation { powered.append($0) } }
        switch radio?.state {
        case .poweredOn: break
        case .unauthorized: throw Trouble("Bluetooth is off for this app. Turn it on in Settings, under Privacy & Security, Bluetooth.")
        case .unsupported: throw Trouble("There is no Bluetooth here.")
        default: throw Trouble("Bluetooth is off. Turn it on, then try again.")
        }
        found = [:]; looking = true
        for known in radio?.retrieveConnectedPeripherals(withServices: [service]) ?? [] { found[known.identifier] = known }
        radio?.scanForPeripherals(withServices: [service])
        try await Task.sleep(for: .seconds(6))
        radio?.stopScan(); looking = false
        return found.values.map { ["id": $0.identifier.uuidString, "name": $0.name ?? "Heart rate sensor"] }
    }
    func use(_ id: String?, name: String?) {
        if let mine { radio?.cancelPeripheralConnection(mine) }; mine = nil
        keep.set(id, forKey: "strap"); keep.set(name, forKey: "strapName")
        connect()
    }
    private func connect() {
        guard let id, let radio, radio.state == .poweredOn, mine?.state != .connected else { return }
        guard let it = found[id] ?? radio.retrievePeripherals(withIdentifiers: [id]).first else { return }
        mine = it; it.delegate = self
        radio.connect(it)   // waits, for days if need be, until it is near
    }
    /// the number in a packet of the heart rate service
    nonisolated static func read(_ data: Data) -> Int? {
        let b = [UInt8](data); guard b.count > 1 else { return nil }
        if b[0] & 1 == 0 { return Int(b[1]) }
        return b.count > 2 ? Int(b[1]) | Int(b[2]) << 8 : nil
    }
}

extension Strap: CBCentralManagerDelegate, CBPeripheralDelegate {
    nonisolated func centralManagerDidUpdateState(_ central: CBCentralManager) { MainActor.assumeIsolated { powered.forEach { $0.resume() }; powered = []; connect() } }
    nonisolated func centralManager(_ central: CBCentralManager, didDiscover peripheral: CBPeripheral, advertisementData: [String: Any], rssi: NSNumber) { MainActor.assumeIsolated { found[peripheral.identifier] = peripheral } }
    nonisolated func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) { MainActor.assumeIsolated { peripheral.discoverServices([service]) } }
    nonisolated func centralManager(_ central: CBCentralManager, didDisconnectPeripheral peripheral: CBPeripheral, error: Error?) { MainActor.assumeIsolated { if peripheral.identifier == id { connect() } } }
    nonisolated func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: Error?) { MainActor.assumeIsolated { peripheral.services?.filter { $0.uuid == service }.forEach { peripheral.discoverCharacteristics([rate], for: $0) } } }
    nonisolated func peripheral(_ peripheral: CBPeripheral, didDiscoverCharacteristicsFor found: CBService, error: Error?) { MainActor.assumeIsolated { found.characteristics?.filter { $0.uuid == rate }.forEach { peripheral.setNotifyValue(true, for: $0) } } }
    nonisolated func peripheral(_ peripheral: CBPeripheral, didUpdateValueFor characteristic: CBCharacteristic, error: Error?) {
        guard let data = characteristic.value, let bpm = Strap.read(data) else { return }
        MainActor.assumeIsolated { Recorder.shared.heart(bpm) }
    }
}

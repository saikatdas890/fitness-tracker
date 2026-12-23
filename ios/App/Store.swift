import Foundation

/// The files this app keeps: finished recordings until the screens have taken them, the one in progress, and a backup.
enum Store {
    static let web = Bundle.main.resourceURL!.appendingPathComponent("web", isDirectory: true)
    static let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
    private static let own: URL = {
        let folder = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Recordings", isDirectory: true)
        /* readable while the phone is locked, because that is when most of it is written */
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true, attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
        return folder
    }()

    // MARK: finished, waiting for the screens

    private static var waiting: URL {
        let folder = own.appendingPathComponent("Inbox", isDirectory: true)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true, attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
        return folder
    }
    @discardableResult static func put(_ item: [String: Any]) -> Bool {
        guard JSONSerialization.isValidJSONObject(item), let data = try? JSONSerialization.data(withJSONObject: item) else { return false }
        let name = String(format: "%.0f-%04d.json", Date().timeIntervalSince1970 * 1000, Int.random(in: 0...9999))
        do { try data.write(to: waiting.appendingPathComponent(name), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication]); return true } catch { note("inbox: \(error)"); return false }
    }
    static func inbox() -> [[String: Any]] {
        let files = ((try? FileManager.default.contentsOfDirectory(at: waiting, includingPropertiesForKeys: nil)) ?? []).sorted { $0.lastPathComponent < $1.lastPathComponent }
        return files.prefix(10).compactMap { file in
            guard let data = try? Data(contentsOf: file), var item = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
            item["file"] = file.lastPathComponent
            return item
        }
    }
    /// Only a name that put() has given: an empty one would mean the whole folder
    static func taken(_ name: String) {
        guard name.range(of: #"^\d+-\d{4}\.json$"#, options: .regularExpression) != nil else { return }
        try? FileManager.default.removeItem(at: waiting.appendingPathComponent(name))
    }

    // MARK: the recording in progress, one line for everything that happens

    private static let current = own.appendingPathComponent("current.jsonl")
    private static var writer: FileHandle?
    static func add(_ event: [Any]) {
        guard JSONSerialization.isValidJSONObject(event), var line = try? JSONSerialization.data(withJSONObject: event) else { return }
        line.append(10)
        if writer == nil {
            if !FileManager.default.fileExists(atPath: current.path) { FileManager.default.createFile(atPath: current.path, contents: nil, attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication]) }
            writer = try? FileHandle(forWritingTo: current)
            _ = try? writer?.seekToEnd()
        }
        try? writer?.write(contentsOf: line)
    }
    static func events() -> [[Any]] {
        guard let text = try? String(contentsOf: current, encoding: .utf8) else { return [] }
        return text.split(separator: "\n").compactMap { try? JSONSerialization.jsonObject(with: Data($0.utf8)) as? [Any] }
    }
    static func clearEvents() { try? writer?.close(); writer = nil; try? FileManager.default.removeItem(at: current) }

    // MARK: a backup that also shows in the Files app

    /// It holds everything, also where someone runs, so nobody can read it while the phone is locked
    static func backUp(_ text: String) throws {
        let folder = documents.appendingPathComponent("Backups", isDirectory: true), day = DateFormatter()
        day.dateFormat = "yyyy-MM-dd"; day.locale = Locale(identifier: "en_US_POSIX")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try Data(text.utf8).write(to: folder.appendingPathComponent("fitness-tracker-backup-\(day.string(from: Date())).json"), options: [.atomic, .completeFileProtection])
        for old in backups().dropFirst(5) { try? FileManager.default.removeItem(at: old) }
    }
    /// newest first
    static func backups() -> [URL] {
        let folder = documents.appendingPathComponent("Backups", isDirectory: true)
        return ((try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []).filter { $0.pathExtension == "json" }.sorted { $0.lastPathComponent > $1.lastPathComponent }
    }

    // MARK: files on their way to another app

    static let sharing = FileManager.default.temporaryDirectory.appendingPathComponent("Sharing", isDirectory: true)

    // MARK: everything

    /// Everything of the person's that is kept outside the web view
    static func wipe() throws {
        clearEvents()
        for folder in [own, documents.appendingPathComponent("Backups", isDirectory: true), sharing] where FileManager.default.fileExists(atPath: folder.path) { try FileManager.default.removeItem(at: folder) }
        try FileManager.default.createDirectory(at: own, withIntermediateDirectories: true, attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
    }
}

/// What went wrong, for whoever looks into it. Debug builds also keep it in a file that the tests read.
func note(_ text: String) {
    NSLog("%@", text)
    #if DEBUG
    let file = Store.documents.appendingPathComponent("log.txt"), line = Data("\(Date()) \(text)\n".utf8)
    if let handle = try? FileHandle(forWritingTo: file) { _ = try? handle.seekToEnd(); try? handle.write(contentsOf: line); try? handle.close() } else { try? line.write(to: file) }
    #endif
}

extension Date {
    /// milliseconds since 1970, which is how the web app counts time
    var ms: Double { (timeIntervalSince1970 * 1000).rounded() }
    init(ms: Double) { self.init(timeIntervalSince1970: ms / 1000) }
}

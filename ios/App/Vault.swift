import Foundation
import Security

/// The person's own keys for Gemini and Claude, in the iPhone's keychain: encrypted, readable only while the phone is unlocked, and in no backup.
enum Vault {
    static let names = ["claude", "gemini"]
    private static func item(_ name: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "meal reader", kSecAttrAccount as String: name]
    }

    static func read(_ name: String) -> String? {
        var ask = item(name), found: CFTypeRef?
        ask[kSecReturnData as String] = true; ask[kSecMatchLimit as String] = kSecMatchLimitOne
        guard names.contains(name), SecItemCopyMatching(ask as CFDictionary, &found) == errSecSuccess, let data = found as? Data else { return nil }
        return String(decoding: data, as: UTF8.self)
    }
    /// nil takes it away
    static func keep(_ name: String, _ key: String?) throws {
        guard names.contains(name) else { throw Trouble("There is no place for that key.") }
        SecItemDelete(item(name) as CFDictionary)
        guard let key, !key.isEmpty else { return }
        var new = item(name)
        new[kSecValueData as String] = Data(key.utf8); new[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        let said = SecItemAdd(new as CFDictionary, nil)
        guard said == errSecSuccess else { throw Trouble("The keychain could not keep the key (\(said)).") }
    }
    static func clear() { for name in names { try? keep(name, nil) } }

    /// The keychain outlives an app that is deleted. Someone who installs it anew, or gets the phone from someone else, starts without the old keys.
    static func forgetEarlierOwner() {
        guard !UserDefaults.standard.bool(forKey: "opened") else { return }
        clear(); UserDefaults.standard.set(true, forKey: "opened")
    }
}

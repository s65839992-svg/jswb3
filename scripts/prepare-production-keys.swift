// macOS login keychain only. No export, update, deletion or network operations.
import Foundation
import Security

func fail(_ step: String, _ status: OSStatus) -> Never {
    print("\(step) failed (OSStatus \(status))")
    exit(1)
}

let service = "JSwb3 Production · jswb3.dev"
let names = ["ADMIN_TOTP_KEY", "AUTH_CODE_KEY"]
var login: SecKeychain?
let path = FileManager.default.homeDirectoryForCurrentUser
    .appendingPathComponent("Library/Keychains/login.keychain-db").path
guard FileManager.default.fileExists(atPath: path) else { fail("Login keychain missing", errSecNoSuchKeychain) }
let opened = SecKeychainOpen(path, &login)
guard opened == errSecSuccess, let login else { fail("Open login keychain", opened) }
for name in names {
    let identity: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: service,
        kSecAttrAccount as String: name
    ]
    var lookup = identity
    lookup[kSecMatchSearchList as String] = [login]
    lookup[kSecReturnAttributes as String] = true
    let status = SecItemCopyMatching(lookup as CFDictionary, nil)
    if status == errSecSuccess {
        print("\(name) already present, unchanged")
        continue
    }
    guard status == errSecItemNotFound else { fail("Check \(name)", status) }
    var bytes = [UInt8](repeating: 0, count: 32)
    let random = SecRandomCopyBytes(kSecRandomDefault, 32, &bytes)
    guard random == errSecSuccess else { fail("Random generation", random) }
    let encoded = Data(bytes).base64EncodedString()
        .replacingOccurrences(of: "+", with: "-")
        .replacingOccurrences(of: "/", with: "_")
        .replacingOccurrences(of: "=", with: "")
    precondition(encoded.utf8.count == 43)
    var item = identity
    item[kSecUseKeychain as String] = login
    item[kSecAttrLabel as String] = service + " · " + name
    item[kSecValueData as String] = Data(encoded.utf8)
    let added = SecItemAdd(item as CFDictionary, nil)
    guard added == errSecSuccess else { fail("Add \(name)", added) }
    let checked = SecItemCopyMatching(lookup as CFDictionary, nil)
    guard checked == errSecSuccess else { fail("Verify metadata \(name)", checked) }
    print("\(name) created, metadata verified")
}

// Metadata only. Never request kSecReturnData or log returned attributes.
import Foundation
import Security

let service = "JSwb3 Production · jswb3.dev"
let sender = "RESEND_API_KEY"
let path = FileManager.default.homeDirectoryForCurrentUser
    .appendingPathComponent("Library/Keychains/login.keychain-db").path
var login: SecKeychain?
guard SecKeychainOpen(path, &login) == errSecSuccess, let login else {
    print("login keychain unavailable")
    exit(2)
}
func matches(_ fields: [String:String], loginOnly: Bool = true, internet: Bool = false) -> Bool {
    var query: [String:Any] = fields
    query[kSecClass as String] = internet ? kSecClassInternetPassword : kSecClassGenericPassword
    query[kSecReturnAttributes as String] = true
    if loginOnly { query[kSecMatchSearchList as String] = [login] }
    let status = SecItemCopyMatching(query as CFDictionary, nil)
    guard status == errSecSuccess || status == errSecItemNotFound else {
        print("metadata query failed: \(status)")
        exit(2)
    }
    return status == errSecSuccess
}
let account = kSecAttrAccount as String
let svc = kSecAttrService as String
let label = kSecAttrLabel as String
var ready = true
for name in ["ADMIN_TOTP_KEY","AUTH_CODE_KEY",sender] {
    let fields = [account:name,svc:service]
    let present = matches(fields)
    print(name, present ? "present" : "missing")
    if !present {
        ready = false
        if name == sender {
            print("exact in search list", matches(fields,loginOnly:false))
            print("same label and account",matches([label:service,account:sender]))
            print("same account in login",matches([account:sender]))
            print("reversed fields",matches([account:service,svc:sender]))
            print("key name as label",matches([label:sender]))
            print("internet account",matches([account:sender],loginOnly:false,internet:true))
            print("internet label",matches([label:service],loginOnly:false,internet:true))
            print("internet sender label",matches([label:"JSwb3-Production-Send"],loginOnly:false,internet:true))
            print("other login service format",matches([svc:service+" · "+sender]))
            print("sender name as service",matches([svc:"JSwb3-Production-Send"]))
        }
    }
}
exit(ready ? 0 : 1)

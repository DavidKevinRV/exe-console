import Foundation
import Security

// Compartir únicamente la dirección y un identificador aleatorio de la vinculación.
struct WidgetConnection: Codable, Sendable {
    let base: URL
    let pairing: UUID

    private static var query: [String: Any] {
        var q: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "dev.keew.console.widgets",
            kSecAttrAccount as String: "connection"
        ]
        q[kSecAttrAccessGroup as String] = Bundle.main.object(forInfoDictionaryKey: "ConsoleAccessGroup")
        return q
    }

    static func read() -> Self? {
        var q = query
        q[kSecReturnData as String] = true
        var result: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &result) == errSecSuccess,
              let data = result as? Data else { return nil }
        return try? JSONDecoder().decode(Self.self, from: data)
    }

    static func sync(_ base: URL?) -> Bool {
        guard let base else { return SecItemDelete(query as CFDictionary) == errSecSuccess }
        guard read()?.base != base else { return false }
        guard let data = try? JSONEncoder().encode(Self(base: base, pairing: UUID())) else { return false }
        let attrs: [String: Any] = [kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
        let status = SecItemUpdate(query as CFDictionary, attrs as CFDictionary)
        if status == errSecItemNotFound {
            return SecItemAdd(query.merging(attrs) { _, value in value } as CFDictionary, nil) == errSecSuccess
        }
        return status == errSecSuccess
    }
}

struct WidgetRoute: Hashable, Sendable {
    enum Action: String { case project, chat, new, prd }
    let action: Action
    let repo: String
    let id: String
    let pairing: UUID

    init(_ action: Action, repo: String, id: String = "", pairing: UUID) {
        self.action = action
        self.repo = repo
        self.id = id
        self.pairing = pairing
    }

    var url: URL {
        var parts = URLComponents()
        parts.scheme = "execonsole"
        parts.host = "widget"
        parts.path = "/" + action.rawValue
        parts.queryItems = [URLQueryItem(name: "repo", value: repo), URLQueryItem(name: "id", value: id),
                            URLQueryItem(name: "pairing", value: pairing.uuidString)]
        return parts.url!
    }

    init?(_ url: URL) {
        guard url.scheme == "execonsole", url.host == "widget",
              let action = Action(rawValue: String(url.path.dropFirst())),
              let args = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems,
              let repo = args.first(where: { $0.name == "repo" })?.value, !repo.isEmpty,
              let pairing = UUID(uuidString: args.first(where: { $0.name == "pairing" })?.value ?? "") else { return nil }
        self.init(action, repo: repo, id: args.first(where: { $0.name == "id" })?.value ?? "", pairing: pairing)
    }
}

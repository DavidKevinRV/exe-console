import Foundation

// Mismo contrato que la web: /api/* (REST + SSE) y /pty|/chat/:id (WebSocket). Ver server/plugin.js.

struct ContextUsage: Decodable, Hashable {
    let total: Int
    let max: Int
    let compactsAt: Int?

    var fraction: Double { max > 0 ? Double(total) / Double(max) : 0 }
    var percent: Int { Int((fraction * 100).rounded()) }
}

struct ChatMetrics: Decodable, Hashable {
    let context: ContextUsage?
}

struct MetricEvent: Decodable {
    let id: String
    let metrics: ChatMetrics
}

struct Session: Decodable, Identifiable, Hashable {
    let id: String
    let agent: String
    let repo: String
    let alive: Bool
    let waiting: Bool
    let title: String?
    let metrics: ChatMetrics?
    var displayName: String { chatTitle(title, fallback: id) }
}

struct ConsoleState: Decodable {
    let repo: String
    let repos: [String]
    let agents: [String]
    let sessions: [Session]
    let features: [Feature]
}

struct ServerError: LocalizedError {
    let errorDescription: String?
}

struct Server {
    let base: URL

    /// "mac.tail.ts.net" o "https://mac.tail.ts.net" -> URL https; nil si no es válida.
    init?(_ text: String) {
        let raw = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !raw.isEmpty, let url = URL(string: raw.contains("://") ? raw : "https://\(raw)"), url.host != nil else { return nil }
        base = url
    }

    private static let session: URLSession = {
        let config = URLSessionConfiguration.default
        config.timeoutIntervalForRequest = 30
        return URLSession(configuration: config)
    }()

    func url(_ path: String, _ query: [String: String] = [:]) -> URL {
        var parts = URLComponents(url: base.appending(path: path), resolvingAgainstBaseURL: false)!
        if !query.isEmpty { parts.queryItems = query.map { URLQueryItem(name: $0.key, value: $0.value) } }
        return parts.url!
    }

    func socketURL(_ path: String) -> URL {
        var parts = URLComponents(url: base.appending(path: path), resolvingAgainstBaseURL: false)!
        parts.scheme = parts.scheme == "http" ? "ws" : "wss"
        return parts.url!
    }

    func socket(_ path: String) -> URLSessionWebSocketTask {
        let task = Self.session.webSocketTask(with: socketURL(path))
        task.maximumMessageSize = 16 << 20 // el scrollback y el snapshot del chat llegan en un solo mensaje
        return task
    }

    func request<T: Decodable>(_ method: String, _ path: String, query: [String: String] = [:], body: (any Encodable)? = nil) async throws -> T {
        var req = URLRequest(url: url(path, query))
        req.httpMethod = method
        if let body {
            req.setValue("application/json", forHTTPHeaderField: "content-type")
            req.httpBody = try JSONEncoder().encode(body)
        }
        let (data, response) = try await Self.session.data(for: req)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            let message = (try? JSONDecoder().decode([String: String].self, from: data))?["error"]
            throw ServerError(errorDescription: message ?? "HTTP \(status)")
        }
        return try JSONDecoder().decode(T.self, from: data)
    }

    /// Líneas del SSE de /api/events; termina cuando se corta la conexión.
    func events() async throws -> AsyncLineSequence<URLSession.AsyncBytes> {
        var req = URLRequest(url: url("api/events"))
        req.timeoutInterval = .infinity
        let (bytes, _) = try await Self.session.bytes(for: req)
        return bytes.lines
    }
}

/// GET /api/settings: lo que la Mac guarda en config.json.
struct ConsoleSettings: Decodable {
    struct Remote: Decodable { let host: String; let user: String }
    let project: String
    let python: String
    let remote: Remote?
    let repos: [String]
    let agents: [String: [String]]
    let relayAt: Int
}

struct Empty: Decodable {}
struct Created: Decodable { let id: String }

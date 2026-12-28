import AppIntents
import WidgetKit
import SwiftUI

struct WidgetState: Decodable {
    struct Session: Decodable {
        struct Metrics: Decodable { let status: String? }
        let id, agent, repo: String
        let alive, waiting: Bool
        let title: String?
        let metrics: Metrics?
    }
    struct Feature: Decodable {
        struct Phase: Decodable {
            struct Work: Decodable { let state: String }
            let state: String
            let tasks: [Work]
        }
        let feature, mode, state: String
        let phases: [Phase]
    }
    let repo: String
    let repos: [String]
    let sessions: [Session]
    let features: [Feature]
    let error: String?

    var chats: [Session] { sessions.filter { $0.agent == "chat" && $0.alive } }

    static func fetch(_ connection: WidgetConnection, repo: String? = nil) async throws -> Self {
        var url = connection.base.appending(path: "api/state")
        if let repo { url.append(queryItems: [.init(name: "repo", value: repo)]) }
        let request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 10)
        let (data, response) = try await URLSession.shared.data(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
        return try JSONDecoder().decode(Self.self, from: data)
    }
}

enum Indicator: String, Codable {
    case waiting, working, ready, active, blocked, review, commit, drafting, pending, done
    var name: String {
        switch self {
        case .waiting: "Te espera"
        case .working: "Trabajando"
        case .ready: "Listo"
        case .active: "En curso"
        case .blocked: "Bloqueado"
        case .review: "Revisión"
        case .commit: "Por confirmar"
        case .drafting: "Redactando"
        case .pending: "Pendiente"
        case .done: "Terminado"
        }
    }
    var color: Color {
        switch self {
        case .waiting, .commit: Ink.accent
        case .working, .active, .drafting: Ink.active
        case .blocked: Ink.alert
        case .review: Ink.review
        case .ready, .done: Ink.ok
        case .pending: Ink.muted
        }
    }
    var priority: Int {
        switch self {
        case .blocked, .waiting, .commit: 0
        case .review: 1
        case .done, .ready: 3
        default: 2
        }
    }
}

struct WidgetRow: Codable {
    let title, repo: String
    let status: Indicator
    var percent: Int?
    var sessionID: String?
    var target: String { sessionID ?? title }
}

extension WidgetState {
    var chatRows: [WidgetRow] {
        chats.map { chat in
            let status: Indicator = switch chat.metrics?.status {
            case _ where chat.waiting: .waiting
            case "waiting": .waiting
            case "working": .working
            case "idle": .ready
            default: .active
            }
            return WidgetRow(title: chatTitle(chat.title, fallback: chat.id), repo: chat.repo, status: status, sessionID: chat.id)
        }.sorted { $0.status.priority < $1.status.priority }
    }

    var prdRows: [WidgetRow] {
        features.filter { $0.mode == "prd" }.map { feature in
            let phases = feature.phases.map(\.state)
            let status: Indicator
            if feature.state == "done" { status = .done }
            else if phases.contains("blocked") || phases.contains("escalated") { status = .blocked }
            else if phases.contains("awaiting_commit") { status = .commit }
            else if feature.state == "prd_ready" || phases.contains("reviewing") || phases.contains("code_review") { status = .review }
            else if feature.state == "drafting_prd" { status = .drafting }
            else if feature.state == "in_progress" { status = .active }
            else { status = .pending }
            let tasks = feature.phases.flatMap(\.tasks)
            let percent = tasks.isEmpty ? nil : 100 * tasks.filter { $0.state == "done" }.count / tasks.count
            return WidgetRow(title: feature.feature, repo: repo, status: status, percent: percent)
        }.sorted { $0.status.priority < $1.status.priority }
    }
}

struct ProjectOptions: DynamicOptionsProvider {
    func results() async throws -> [String] {
        guard let connection = WidgetConnection.read() else { return [] }
        return try await WidgetState.fetch(connection).repos
    }
}

struct Shortcut: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Destino"
    static let defaultQuery = ShortcutQuery()
    let id: String
    var title: String?
    var route: WidgetRoute? { URL(string: id).flatMap(WidgetRoute.init) }
    var displayRepresentation: DisplayRepresentation {
        let name = ((route?.repo ?? "") as NSString).lastPathComponent
        let label = route?.action == .chat ? chatTitle(title, fallback: route?.id ?? "") : "Nuevo chat"
        return DisplayRepresentation(title: "\(label) · \(name)")
    }
}

struct ShortcutQuery: EntityQuery {
    func entities(for identifiers: [String]) async throws -> [Shortcut] {
        identifiers.map { Shortcut(id: $0) }.filter { $0.route != nil }
    }
    func suggestedEntities() async throws -> [Shortcut] {
        guard let connection = WidgetConnection.read() else { return [] }
        let state = try await WidgetState.fetch(connection)
        let projects = state.repos.map { WidgetRoute(.new, repo: $0, pairing: connection.pairing) }
        let favorites = state.chats.map { chat in
            let route = WidgetRoute(.chat, repo: chat.repo, id: chat.id, pairing: connection.pairing)
            return Shortcut(id: route.url.absoluteString, title: chat.title)
        }
        return projects.map { Shortcut(id: $0.url.absoluteString) } + favorites
    }
}

enum Board { case chats, shortcut, prds }

protocol BoardConfig: WidgetConfigurationIntent {
    static var board: Board { get }
    var project: String? { get }
    var shortcut: Shortcut? { get }
}
extension BoardConfig {
    var project: String? { nil }
    var shortcut: Shortcut? { nil }
}

struct ChatsConfig: BoardConfig {
    static let title: LocalizedStringResource = "Chats activos"
    static let board = Board.chats
}
struct PRDConfig: BoardConfig {
    static let title: LocalizedStringResource = "Estado de PRDs"
    static let board = Board.prds
    @Parameter(title: "Repositorio", optionsProvider: ProjectOptions()) var project: String?
}
struct QuickConfig: BoardConfig {
    static let title: LocalizedStringResource = "Acceso al chat"
    static let board = Board.shortcut
    @Parameter(title: "Destino") var shortcut: Shortcut?
}

struct RefreshConsole: AppIntent {
    static let title: LocalizedStringResource = "Actualizar consola"
    static let isDiscoverable = false
    func perform() async throws -> some IntentResult {
        WidgetCenter.shared.reloadAllTimelines()
        return .result()
    }
}

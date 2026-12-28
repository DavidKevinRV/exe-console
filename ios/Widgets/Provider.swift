import WidgetKit
import Foundation

struct BoardEntry: TimelineEntry, Codable {
    var date = Date()
    var pairing: UUID?
    var repo = ""
    var chat = ""
    var chatName: String?
    var rows: [WidgetRow] = []
    var message: String?
    var stale = false
}

struct Provider<Config: BoardConfig>: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> BoardEntry {
        let rows: [WidgetRow] = Config.board == .prds
            ? [.init(title: "Acceso móvil", repo: "exe-console", status: .review, percent: 80),
               .init(title: "Historial", repo: "exe-console", status: .active, percent: 45)]
            : [.init(title: "chat-1", repo: "exe-console", status: .waiting),
               .init(title: "chat-2", repo: "api", status: .working)]
        return BoardEntry(pairing: UUID(), repo: "exe-console", rows: rows)
    }

    func snapshot(for configuration: Config, in context: Context) async -> BoardEntry {
        if context.isPreview { return placeholder(in: context) }
        return await load(configuration)
    }

    func timeline(for configuration: Config, in context: Context) async -> Timeline<BoardEntry> {
        let entry = await load(configuration)
        return Timeline(entries: [entry], policy: .after(Date().addingTimeInterval(900)))
    }

    func load(_ config: Config) async -> BoardEntry {
        guard let connection = WidgetConnection.read() else { return BoardEntry(message: "Abre exe y conecta tu Mac") }
        let pairing = connection.pairing
        let route = config.shortcut?.route
        if let route, route.pairing != pairing { return BoardEntry(message: "Elige otro destino") }
        let repo = config.project ?? route?.repo
        let key = "\(pairing).\(Config.board).\(repo ?? "").\(route?.id ?? "")"
        let cache = UserDefaults.standard
        do {
            let state = try await WidgetState.fetch(connection, repo: repo)
            if let repo, repo != state.repo { return BoardEntry(message: "Elige otro repositorio") }
            var entry = BoardEntry(pairing: pairing, repo: state.repo)
            switch Config.board {
            case .chats: entry.rows = state.chatRows
            case .prds:
                if state.error != nil { return BoardEntry(message: "No se pudieron leer los PRDs") }
                entry.rows = state.prdRows
            case .shortcut:
                if let route, route.action == .chat {
                    entry.chat = route.id
                    if let current = state.chats.first(where: { $0.repo == route.repo && $0.id == route.id }) {
                        entry.chatName = chatTitle(current.title, fallback: current.id)
                    } else {
                        entry.message = "Chat cerrado"
                    }
                }
            }
            cache.set(try JSONEncoder().encode(entry), forKey: key)
            return entry
        } catch {
            if let data = cache.data(forKey: key), var last = try? JSONDecoder().decode(BoardEntry.self, from: data) {
                last.stale = true
                return last
            }
            return BoardEntry(message: "Sin conexión con la Mac")
        }
    }
}

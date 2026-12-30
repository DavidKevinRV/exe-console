import Foundation
import Observation
import WidgetKit

/// Repos y sesiones del servidor. Todo vive en la Mac: aquí solo se muestra y se pide.
@Observable
final class Console {
    var server: Server?
    private(set) var metrics: [String: ChatMetrics] = [:]
    var state: ConsoleState? {
        didSet {
            metrics = Dictionary(uniqueKeysWithValues: (state?.sessions ?? []).compactMap { session in
                session.metrics.map { (session.id, $0) }
            })
        }
    }

    var repo: String? // nil = el que elija el servidor (el proyecto principal)
    var error: String?
    var offline = false // no se llega a la Mac: casi siempre es la VPN de Tailscale apagada
    private var listening: Task<Void, Never>?

    var sessions: [Session] {
        guard let state else { return [] }
        return state.sessions.filter { $0.repo == state.repo }
    }

    var features: [Feature] { state?.features ?? [] }

    /// Sesiones vivas de un repo: con al menos una, el repo es un proyecto activo.
    func live(_ repo: String) -> Int { state?.sessions.filter { $0.repo == repo && $0.alive }.count ?? 0 }
    func waiting(_ repo: String) -> Bool { state?.sessions.contains { $0.repo == repo && $0.waiting } ?? false }

    func connect(_ server: Server?) {
        if WidgetConnection.sync(server?.base) { WidgetCenter.shared.reloadAllTimelines() }
        self.server = server
        state = nil
        error = nil
        offline = false
        resumeEvents()
    }

    func resumeEvents() {
        listening?.cancel()
        guard server != nil else { return }
        listening = Task { await listen() }
    }

    func load() async {
        guard let server else { return }
        do {
            let requested = repo
            let next: ConsoleState = try await server.request("GET", "api/state", query: requested.map { ["repo": $0] } ?? [:])
            guard requested == repo, server.base == self.server?.base, !Task.isCancelled else { return }
            let changed = state?.sessions != next.sessions || state?.repos != next.repos ||
                (state?.repo == next.repo && state?.features != next.features)
            state = next
            if changed { WidgetCenter.shared.reloadAllTimelines() }
            error = nil
            offline = false
        } catch {
            guard !Task.isCancelled, server.base == self.server?.base else { return }
            fail(error)
        }
    }

    func select(repo: String) async {
        self.repo = repo
        await load()
    }

    /// Devuelve la sesión creada para abrirla de inmediato.
    /// resume: id de una conversación guardada de Claude Code (solo chat).
    func create(agent: String, resume: String? = nil) async -> Session? {
        guard let server, let state else { return nil }
        var body = ["agent": agent, "repo": state.repo]
        body["resume"] = resume
        do {
            let created: Created = try await server.request("POST", "api/sessions", body: body)
            await load()
            return self.state?.sessions.first { $0.id == created.id }
        } catch {
            fail(error)
            return nil
        }
    }

    func close(_ session: Session) async {
        guard let server else { return }
        do {
            let _: Empty = try await server.request("DELETE", "api/sessions/\(session.id)")
        } catch {
            fail(error)
        }
        await load()
    }

    private static let unreachable: Set<URLError.Code> = [
        .cannotFindHost, .dnsLookupFailed, .cannotConnectToHost, .timedOut, .notConnectedToInternet, .networkConnectionLost,
    ]

    private func fail(_ error: Error) {
        if let code = (error as? URLError)?.code, Self.unreachable.contains(code) {
            offline = true
            self.error = nil
        } else {
            self.error = error.localizedDescription
        }
    }

    /// El SSE avisa cuando cambian las sesiones; se recarga el estado. Se reconecta solo.
    private func listen() async {
        while !Task.isCancelled, let server {
            await load()
            guard !Task.isCancelled else { return }
            if offline {
                try? await Task.sleep(for: .seconds(2))
                continue
            }
            do {
                // El servidor emite una sola línea data por evento. Las métricas no requieren recargar flow.py.
                var kind = ""
                for try await line in try await server.events() {
                    guard !Task.isCancelled else { return }
                    if line.hasPrefix("event: ") {
                        kind = String(line.dropFirst(7))
                    } else if line.hasPrefix("data: ") {
                        if kind == "metrics",
                           let update = try? JSONDecoder().decode(MetricEvent.self, from: Data(line.dropFirst(6).utf8)) {
                            if metrics[update.id] != update.metrics { metrics[update.id] = update.metrics }
                        } else if ["sessions", "relay", "flow"].contains(kind) {
                            await load()
                        }
                        kind = ""
                    }
                }
            } catch {}
            try? await Task.sleep(for: .seconds(2))
        }
    }
}

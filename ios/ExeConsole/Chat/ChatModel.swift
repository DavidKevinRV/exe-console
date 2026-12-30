import Foundation
import Observation

// Los mensajes del WebSocket /chat/:id. Ver createChat().attach/receive en server/chat.js.

struct Option: Decodable, Hashable {
    let label: String
    let description: String?
}

struct Question: Decodable, Hashable {
    let question: String
    let header: String?
    let options: [Option]
    let multiSelect: Bool?
}

/// kind: user | assistant | tool | error | note | ask | permission | mcp
struct Item: Decodable, Identifiable {
    let id: String
    let kind: String
    let text: String?
    let name: String?
    let detail: String?
    let state: String?
    let result: String?
    let title: String?
    let questions: [Question]?
}

struct Model: Decodable, Hashable {
    let value: String
    let displayName: String
}

struct Subagent: Decodable, Identifiable {
    let id: String
    var name: String?
    var description: String?
    var state: String?
    var summary: String?
    var tokens: Int?
    var items: [Item]?
}

private struct Envelope: Decodable {
    let t: String
    // item
    let item: Item?
    let agentID: String?
    let agent: Subagent?
    let agents: [Subagent]?
    // snapshot
    let items: [Item]?
    // status / snapshot
    let status: String?
    let alive: Bool?
    // models / snapshot
    let models: [Model]?
    let selected: String?
    // suggestion / snapshot
    let suggestion: String?

    enum CodingKeys: String, CodingKey { case t, item, agent, agents, items, status, alive, models, selected, suggestion }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        t = try c.decode(String.self, forKey: .t)
        item = try c.decodeIfPresent(Item.self, forKey: .item)
        // Los eventos de actividad llevan un ID y los de progreso, un objeto.
        agentID = t == "item" ? try c.decodeIfPresent(String.self, forKey: .agent) : nil
        agent = t == "agent" ? try c.decode(Subagent.self, forKey: .agent) : nil
        agents = try? c.decode([Subagent].self, forKey: .agents)
        items = try c.decodeIfPresent([Item].self, forKey: .items)
        status = try c.decodeIfPresent(String.self, forKey: .status)
        alive = try c.decodeIfPresent(Bool.self, forKey: .alive)
        models = try c.decodeIfPresent([Model].self, forKey: .models)
        selected = try c.decodeIfPresent(String.self, forKey: .selected)
        suggestion = try c.decodeIfPresent(String.self, forKey: .suggestion)
    }
}

@Observable
final class ChatModel {
    var items: [Item] = []
    var agents: [String: Subagent] = [:]
    var status = "idle"
    var alive = true
    var connected = false
    var suggestion = ""
    var models: [Model] = []
    var selected: String?
    var error: String?
    private var task: URLSessionWebSocketTask?

    private var connection: Task<Void, Never>?

    func open(_ server: Server, id: String) {
        guard connection == nil else { return }
        connection = Task { await listen(server, id: id) }
    }

    func close() {
        connection?.cancel()
        connection = nil
        task?.cancel(with: .goingAway, reason: nil)
        task = nil
        connected = false
        error = nil
    }

    private func listen(_ server: Server, id: String) async {
        var delay = 1
        while !Task.isCancelled {
            let socket = server.socket("chat/\(id)")
            task = socket
            socket.resume()
            do {
                while !Task.isCancelled {
                    let message = try await socket.receive()
                    // Una respuesta de la conexión anterior puede llegar al reanudar.
                    guard !Task.isCancelled, task === socket else { return }
                    if case .string(let text) = message { apply(text) }
                    if connected { delay = 1 }
                }
            } catch {
                guard !Task.isCancelled, task === socket else { return }
                socket.cancel(with: .goingAway, reason: nil)
                task = nil
                connected = false
                guard alive else {
                    connection = nil
                    return
                }
                self.error = "Reconectando…"
                try? await Task.sleep(for: .seconds(delay))
                delay = min(delay * 2, 15)
            }
        }
    }

    func apply(_ text: String) {
        guard let msg = try? JSONDecoder().decode(Envelope.self, from: Data(text.utf8)) else { return }
        switch msg.t {
        case "item":
            guard let item = msg.item else { return }
            if let id = msg.agentID {
                var agent = agents[id] ?? Subagent(id: id)
                if agent.items == nil { agent.items = [] }
                if let index = agent.items?.firstIndex(where: { $0.id == item.id }) {
                    agent.items?[index] = item
                } else {
                    agent.items?.append(item)
                }
                agents[id] = agent
            } else if let index = items.firstIndex(where: { $0.id == item.id }) {
                items[index] = item
            } else {
                items.append(item)
            }
        case "agent":
            guard var agent = msg.agent else { return }
            agent.items = agent.items ?? agents[agent.id]?.items
            agents[agent.id] = agent
        case "snapshot":
            connected = true
            error = nil
            agents = [:]
            for agent in msg.agents ?? [] { agents[agent.id] = agent }
            items = msg.items ?? []
            models = msg.models ?? []
            selected = msg.selected
            suggestion = msg.suggestion ?? ""
        case "models":
            models = msg.models ?? []
            selected = msg.selected
        case "suggestion":
            suggestion = msg.suggestion ?? ""
        default:
            break
        }
        if let status = msg.status { self.status = status }
        if let alive = msg.alive { self.alive = alive }
    }

    private func post(_ msg: [String: Any]) {
        guard connected, let task, let data = try? JSONSerialization.data(withJSONObject: msg) else { return }
        task.send(.string(String(decoding: data, as: UTF8.self))) { _ in }
    }

    func send(_ text: String) { post(["t": "send", "text": text]) }
    func stop() { post(["t": "stop"]) }
    func select(model: String) { post(["t": "model", "value": model]) }
    func answer(_ id: String, answers: [String: String]) { post(["t": "answer", "id": id, "allow": true, "answers": answers]) }
    func permit(_ id: String, allow: Bool) { post(["t": "answer", "id": id, "allow": allow]) }
}

import Foundation
import Observation

@Observable
final class TerminalConnection {
    private(set) var connected = false
    private(set) var retrying = false
    private var socket: URLSessionWebSocketTask?
    private var listener: Task<Void, Never>?

    func open(_ server: Server, id: String, receive: @escaping (String, Bool) -> Void) {
        guard listener == nil else { return }
        listener = Task {
            var delay = 1
            while !Task.isCancelled {
                let current = server.socket("pty/\(id)")
                socket = current
                current.resume()
                do {
                    while !Task.isCancelled {
                        let message = try await current.receive()
                        guard !Task.isCancelled, current === socket else { return }
                        guard case .string(let text) = message else { continue }
                        let first = !connected
                        connected = true
                        retrying = false
                        delay = 1
                        receive(text, first)
                    }
                } catch {
                    guard !Task.isCancelled, current === socket else { return }
                    current.cancel(with: .goingAway, reason: nil)
                    socket = nil
                    connected = false
                    retrying = true
                    try? await Task.sleep(for: .seconds(delay))
                    delay = min(delay * 2, 10)
                }
            }
        }
    }

    func close() {
        listener?.cancel()
        listener = nil
        socket?.cancel(with: .goingAway, reason: nil)
        socket = nil
        connected = false
        retrying = false
    }

    func post(_ msg: [String: Any]) {
        guard connected, let socket, let data = try? JSONSerialization.data(withJSONObject: msg) else { return }
        // Nunca repetir teclas o comandos tras un corte.
        socket.send(.string(String(decoding: data, as: UTF8.self))) { error in
            if error != nil { socket.cancel(with: .goingAway, reason: nil) }
        }
    }
}

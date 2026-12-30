// Ejecutar con node ios/Tests/chatReconnect.mjs desde la raíz del repo.
import Foundation

struct Feature: Decodable {}

@main
struct ChatReconnectTest {
    @MainActor static func main() async throws {
        let server = Server(CommandLine.arguments[1])!
        let terminal = TerminalConnection()
        var buffer = ""
        func openTerminal() {
            terminal.open(server, id: "test") { text, first in
                if first { buffer = "" }
                buffer += text
            }
        }
        func waitForBuffer(_ expected: String) async throws {
            for _ in 0..<100 {
                if terminal.connected && buffer == expected { return }
                try await Task.sleep(for: .milliseconds(50))
            }
            fatalError("Historial incorrecto: \(buffer)")
        }
        openTerminal()
        try await waitForBuffer("buffer-1 delta")
        terminal.close()
        openTerminal()
        openTerminal()
        // El primer intento al regresar falla antes de recibir el historial.
        try await waitForBuffer("buffer-3 delta")
        try await Task.sleep(for: .milliseconds(600))
        precondition(terminal.retrying && !terminal.connected)
        terminal.close()
        let chat = ChatModel()
        func waitForSnapshot(_ text: String) async throws {
            for _ in 0..<100 {
                if chat.connected, chat.items.last?.text == text {
                    precondition(chat.error == nil && chat.items.count == 1)
                    return
                }
                try await Task.sleep(for: .milliseconds(50))
            }
            fatalError("No llegó la conversación actualizada: \(text)")
        }

        chat.open(server, id: "test")
        try await waitForSnapshot("1")
        chat.close()
        precondition(!chat.connected && chat.items.first?.text == "1")
        chat.open(server, id: "test")
        chat.open(server, id: "test")
        try await waitForSnapshot("2")
        // El servidor interrumpe la segunda conexión y después la tercera.
        try await waitForSnapshot("3")
        try await Task.sleep(for: .milliseconds(600))
        precondition(!chat.connected && chat.error != nil)
        chat.close()
        try await Task.sleep(for: .milliseconds(1200))
        precondition(!chat.connected && chat.error == nil)
    }
}

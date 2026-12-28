import SwiftUI

struct LiveChatLink: View {
    let server: Server
    let session: Session
    let open: () -> Void
    let close: () -> Void
    @State private var confirmClose = false
    @State private var stopError: String?

    var body: some View {
        NavigationLink(value: session) { SessionRow(session: session) }
            .contextMenu {
                Button("Abrir chat", systemImage: "bubble.left", action: open)
                Button("Detener agente", systemImage: "stop.circle") {
                    Task { await interrupt() }
                }
                Button("Cerrar sesión", systemImage: "xmark.circle", role: .destructive) {
                    confirmClose = true
                }
            } preview: {
                ChatPeek(server: server, id: session.id, title: session.displayName)
            }
            .confirmationDialog("¿Cerrar «\(session.displayName)»?", isPresented: $confirmClose, titleVisibility: .visible) {
                Button("Cerrar sesión", role: .destructive, action: close)
            }
            .alert("No se pudo detener el agente", isPresented: Binding(
                get: { stopError != nil }, set: { if !$0 { stopError = nil } }
            )) {} message: { Text(stopError ?? "") }
    }

    // El menú puede desmontar la vista previa antes de ejecutar la acción.
    private func interrupt() async {
        let socket = server.socket("chat/\(session.id)")
        socket.resume()
        defer { socket.cancel(with: .normalClosure, reason: nil) }
        do {
            guard case .string(let text) = try await socket.receive() else { throw URLError(.cannotParseResponse) }
            let current = ChatModel()
            current.apply(text)
            guard current.alive, current.status != "idle" else { return }
            try await socket.send(.string(#"{"t":"stop"}"#))
        } catch {
            stopError = error.localizedDescription
        }
    }
}

private struct ChatPeek: View {
    let server: Server
    let id: String
    let title: String
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var chat = ChatModel()

    private var status: (String, Color) {
        if chat.error != nil { return ("Sin conexión", Ink.alert) }
        if !chat.connected { return ("Conectando", Ink.muted) }
        if !chat.alive { return ("Terminó", Ink.muted) }
        switch chat.status {
        case "waiting": return ("Te espera", Ink.accent)
        case "working": return ("Trabajando", Ink.active)
        default: return ("Listo", Ink.ok)
        }
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Image(systemName: "bubble.left").foregroundStyle(Ink.accent)
                Text(title).font(.subheadline.weight(.medium)).lineLimit(2)
                Spacer()
                StatusBadge(title: status.0, tone: status.1).layoutPriority(1)
            }
            .padding(14).background(Ink.surface)
            Divider().overlay(Ink.border)
            if chat.items.isEmpty {
                VStack {
                    if let error = chat.error {
                        Text(error).foregroundStyle(Ink.alert)
                    } else if chat.connected {
                        Text("Sin mensajes todavía").foregroundStyle(Ink.muted)
                    } else {
                        ProgressView().tint(Ink.accent)
                    }
                }
                .padding().frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                // Anclar al último mensaje también cuando crece sin cambiar de ID.
                VStack(alignment: .leading, spacing: 12) {
                    ForEach(chat.items.suffix(8)) { item in
                        entry(item)
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
                .padding(14)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
                .clipped()
                .animation(reduced ? nil : .easeOut(duration: 0.18), value: chat.items.last?.id)
            }
        }
        .frame(width: 330, height: 380)
        .font(.subheadline)
        .foregroundStyle(Ink.text)
        .background(Ink.bg)
        .allowsHitTesting(false)
        .onAppear { chat.open(server, id: id) }
        .onDisappear { chat.close() }
    }

    @ViewBuilder
    private func entry(_ item: Item) -> some View {
        switch item.kind {
        case "user":
            Text(item.text ?? "").lineLimit(3).padding(9)
                .background(Ink.raised, in: .rect(cornerRadius: 10))
                .frame(maxWidth: .infinity, alignment: .trailing)
        case "tool" where item.name == "Agent" || item.name == "Task":
            SubagentCard(item: item, agent: chat.agents[item.id]).lineLimit(2)
        case "tool":
            Label(item.name ?? "Herramienta", systemImage: "wrench.and.screwdriver")
                .font(.caption.monospaced())
                .foregroundStyle(item.state == "error" ? Ink.alert : Ink.muted)
        case "ask", "permission":
            Label(item.questions?.first?.question ?? item.title ?? "Se requiere tu respuesta", systemImage: "questionmark.circle")
                .foregroundStyle(Ink.accent).lineLimit(4)
        default:
            let text = item.text ?? item.title ?? item.name ?? item.kind
            let rich = try? AttributedString(markdown: String(text.suffix(1200)), options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))
            Text(rich ?? AttributedString(text)).lineLimit(7).truncationMode(.head)
                .foregroundStyle(item.kind == "error" ? Ink.alert : item.kind == "assistant" ? Ink.text : Ink.muted)
        }
    }
}

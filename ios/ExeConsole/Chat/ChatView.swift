import SwiftUI

struct ChatView: View {
    let server: Server
    let session: Session
    var draft = "" // texto inicial de la caja; el usuario lo envía
    @Environment(\.accessibilityReduceMotion) private var reduced
    @FocusState private var writing: Bool
    @Environment(\.scenePhase) private var scene
    @Environment(Console.self) private var console
    @State private var chat = ChatModel()
    @State private var text = ""

    var body: some View {
        ScrollViewReader { scroll in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 12) {
                    ForEach(chat.items) { item in
                        ItemView(item: item, chat: chat).id(item.id)
                            .disabled(!chat.connected && (item.kind == "ask" || item.kind == "permission"))
                            .transition(reduced ? .identity : .opacity.combined(with: .offset(y: 8)))
                    }
                    if let error = chat.error {
                        Label(error, systemImage: "arrow.clockwise").foregroundStyle(Ink.muted).font(.footnote)
                    }
                }
                .padding()
            }
            .scrollDismissesKeyboard(.interactively)
            .overlay {
                if chat.items.isEmpty && chat.error == nil {
                    if chat.connected {
                        ContentUnavailableView("Nuevo chat", systemImage: "bubble.left.and.text.bubble.right",
                                               description: Text("Escribe un mensaje o usa /flow para empezar."))
                    } else { ProgressView().tint(Ink.accent) }
                }
            }
            .animation(reduced ? nil : .easeOut(duration: 0.22), value: chat.items.last?.id)
            .defaultScrollAnchor(.bottom)
            .onChange(of: chat.items.last?.id) { scroll.scrollTo(chat.items.last?.id, anchor: .bottom) }
        }
        .background(Ink.bg.ignoresSafeArea())
        .foregroundStyle(Ink.text)
        .font(.subheadline)
        .safeAreaInset(edge: .bottom) { composer }
        .safeAreaInset(edge: .top, spacing: 0) {
            ChatInfoBar(server: server, session: session)
        }
        .navigationTitle(console.state?.sessions.first { $0.id == session.id && $0.repo == session.repo }?.displayName ?? session.displayName)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu {
                    Picker("Modelo", selection: Binding(get: { chat.selected ?? "" }, set: { chat.select(model: $0) })) {
                        ForEach(chat.models, id: \.value) { Text($0.displayName).tag($0.value) }
                    }
                } label: {
                    Text(chat.models.first { $0.value == chat.selected }?.displayName ?? "modelo").font(.caption)
                }
                .disabled(!chat.connected || !chat.alive || chat.models.isEmpty)
            }
        }
        .onAppear {
            if text.isEmpty { text = draft }
        }
        .onChange(of: scene, initial: true) {
            if scene == .background { chat.close() }
            if scene == .active { chat.open(server, id: session.id) }
        }
        .task(id: scene) {
            if scene == .active { await server.trackVisibleChat(session.id) }
        }
        .onDisappear { chat.close() }
    }

    private var composer: some View {
        VStack(alignment: .leading, spacing: 6) {
            // en la web la sugerencia se acepta con Tab; aquí con un toque
            if text.isEmpty, !chat.suggestion.isEmpty {
                Button { text = chat.suggestion } label: {
                    Label(chat.suggestion, systemImage: "arrow.turn.down.right").lineLimit(2).font(.footnote)
                }
                .buttonStyle(.bordered)
            }
            HStack(alignment: .bottom) {
                TextField(chat.alive ? "Mensaje o /comando" : "El chat terminó", text: $text, axis: .vertical)
                    .lineLimit(1...6)
                    .focused($writing)
                    .textFieldStyle(.plain)
                    .padding(.vertical, 12).padding(.leading, 13)
                    .disabled(!chat.alive)
                if chat.status != "idle", text.isEmpty {
                    Button { chat.stop() } label: { Image(systemName: "stop.circle.fill").font(.title2).frame(width: 44, height: 44) }
                        .disabled(!chat.connected)
                        .accessibilityLabel("Detener")
                } else {
                    Button {
                        chat.send(text)
                        text = ""
                    } label: { Image(systemName: "arrow.up.circle.fill").font(.title2).frame(width: 44, height: 44) }
                        .disabled(text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !chat.connected)
                        .accessibilityLabel("Enviar")
                }
            }
            .buttonStyle(Tactile())
            .padding(3)
            .panel(Ink.raised, border: writing ? Ink.accent.opacity(0.65) : Ink.border, radius: 18)
            .animation(reduced ? nil : .snappy(duration: 0.2), value: writing)
            if chat.status != "idle" {
                StatusBadge(title: chat.status == "waiting" ? "Te espera" : "Trabajando…", tone: chat.status == "waiting" ? Ink.accent : Ink.active)
            }
        }
        .padding(.horizontal)
        .padding(.vertical, 8)
        .background(Ink.surface)
        .overlay(alignment: .top) { Divider().overlay(Ink.border) }
    }
}

private struct ItemView: View {
    let item: Item
    let chat: ChatModel
    @State private var open = false

    var body: some View {
        switch item.kind {
        case "user":
            Text(item.text ?? "")
                .padding(10)
                .background(Ink.raised, in: .rect(topLeadingRadius: 16, bottomLeadingRadius: 16, bottomTrailingRadius: 5, topTrailingRadius: 16))
                .padding(.leading, 32)
                .frame(maxWidth: .infinity, alignment: .trailing)
        case "assistant":
            RichMessage(text: item.text ?? "")
        case "error":
            Text(item.text ?? "").foregroundStyle(Ink.alert)
        case "note":
            Text(item.text ?? "").foregroundStyle(Ink.muted).font(.footnote)
        case "tool" where item.name == "Agent" || item.name == "Task":
            SubagentCard(item: item, agent: chat.agents[item.id])
        case "tool":
            DisclosureGroup(isExpanded: $open) {
                Text([item.detail, item.result].compactMap { $0 }.joined(separator: "\n\n"))
                    .font(.caption.monospaced())
                    .textSelection(.enabled)
            } label: {
                Label("\(item.name ?? "herramienta") · \(item.state ?? "")", systemImage: "wrench.and.screwdriver")
                    .font(.footnote)
                    .foregroundStyle(item.state == "error" ? Ink.alert : Ink.muted)
            }
        case "ask":
            AskCard(item: item, chat: chat)
        case "permission":
            VStack(alignment: .leading, spacing: 8) {
                Text(item.title ?? "Permiso").bold()
                Text(item.detail ?? "").font(.caption.monospaced()).lineLimit(12)
                if item.state == "pending" {
                    HStack {
                        Button("Permitir") { chat.permit(item.id, allow: true) }.buttonStyle(PrimaryAction())
                        Button("Rechazar", role: .destructive) { chat.permit(item.id, allow: false) }.buttonStyle(.bordered)
                    }
                } else {
                    Text(item.state ?? "").foregroundStyle(Ink.muted)
                }
            }
            .padding()
            .panel(Ink.surface, border: item.state == "pending" ? Ink.accent : Ink.border)
        default:
            // mcp y lo que venga después: por ahora se maneja desde la Mac
            Text("[\(item.kind)] disponible en la consola de la Mac").foregroundStyle(Ink.muted).font(.footnote)
        }
    }


}

/// Mismas reglas que la web: varias opciones solo si multiSelect; "otra" reemplaza la elección única.
private struct AskCard: View {
    let item: Item
    let chat: ChatModel
    @State private var picked: [Int: [String]] = [:]
    @State private var other: [Int: String] = [:]

    private var questions: [Question] { item.questions ?? [] }

    private func answer(_ i: Int) -> String {
        let free = other[i, default: ""].trimmingCharacters(in: .whitespacesAndNewlines)
        let chosen = picked[i, default: []]
        if questions[i].multiSelect == true { return (chosen + (free.isEmpty ? [] : [free])).joined(separator: ", ") }
        return free.isEmpty ? chosen.joined(separator: ", ") : free
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            ForEach(Array(questions.enumerated()), id: \.offset) { i, q in
                VStack(alignment: .leading, spacing: 6) {
                    if let header = q.header { Text(header.uppercased()).font(.caption2).foregroundStyle(Ink.muted) }
                    Text(q.question).bold()
                    ForEach(q.options, id: \.label) { option in
                        let on = picked[i, default: []].contains(option.label)
                        Button {
                            toggle(i, option.label, multi: q.multiSelect == true)
                        } label: {
                            HStack(alignment: .top) {
                                Image(systemName: on ? "checkmark.circle.fill" : "circle")
                                VStack(alignment: .leading) {
                                    Text(option.label)
                                    if let d = option.description { Text(d).font(.caption).foregroundStyle(Ink.muted) }
                                }
                            }
                            .padding(10)
                            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                            .panel(Ink.raised, border: on ? Ink.accent : Ink.border, radius: 8)
                        }
                        .buttonStyle(Tactile())
                        .disabled(item.state != "pending")
                    }
                    TextField("Otra respuesta", text: Binding(get: { other[i, default: ""] }, set: { other[i] = $0 }))
                        .consoleField()
                        .disabled(item.state != "pending")
                }
            }
            if item.state == "pending" {
                Button("Responder") {
                    chat.answer(item.id, answers: Dictionary(questions.indices.map { (questions[$0].question, answer($0)) }, uniquingKeysWith: { a, _ in a }))
                }
                .buttonStyle(PrimaryAction())
                .disabled(!questions.indices.allSatisfy { !answer($0).isEmpty })
            } else {
                Text(item.state ?? "").foregroundStyle(Ink.muted)
            }
        }
        .padding()
        .panel(Ink.surface, border: item.state == "pending" ? Ink.accent : Ink.border)
    }

    private func toggle(_ i: Int, _ label: String, multi: Bool) {
        let now = picked[i, default: []]
        if !multi { other[i] = "" }
        picked[i] = now.contains(label) ? now.filter { $0 != label } : multi ? now + [label] : [label]
    }
}

import SwiftUI

/// Mismo Settings que la web: escribe en config.json de la Mac vía /api/settings y /api/repos.
struct SettingsView: View {
    let console: Console
    @Binding var scanning: Bool
    @Binding var editing: Bool
    @State private var settings: ConsoleSettings?
    @State private var agents: [AgentRow] = []
    @State private var relayAt = 320_000
    @State private var error: String?
    @State private var saved = false
    @State private var busy = false
    @State private var removing: String?

    struct AgentRow: Identifiable {
        let id = UUID()
        var name = ""
        var command = ""
    }

    private struct Patch: Encodable {
        let agents: [String: [String]]
        let relayAt: Int
    }

    var body: some View {
        Form {
            Group {
                if let error {
                    Text(error).foregroundStyle(Ink.alert).font(.footnote)
                }
                Section("Interfaz") {
                    if let server = console.server {
                        NavigationLink { NotificationSettings(server: server) } label: {
                            Label("Notificaciones", systemImage: "bell.badge")
                        }
                    } else {
                        Label("Notificaciones · Conecta tu Mac", systemImage: "bell").foregroundStyle(Ink.muted)
                    }
                    NavigationLink { TerminalPreferences() } label: { Label("Teclado y terminal", systemImage: "keyboard") }
                }
                Section("Servidor") {
                    HStack {
                        ConsoleIcon(icon: "desktopcomputer", color: console.offline ? Ink.alert : Ink.active)
                        VStack(alignment: .leading) {
                            Text("Mac").fontWeight(.medium)
                            Text(console.server?.base.host ?? "Sin configurar").font(.caption.monospaced()).foregroundStyle(Ink.muted)
                        }
                    }
                    Button("Escanear QR de la Mac", systemImage: "qrcode.viewfinder") { scanning = true }
                    Button("Escribir servidor a mano", systemImage: "keyboard") { editing = true }
                }
                if let settings {
                    Section {
                        LabeledContent("Proyecto principal", value: name(settings.project))
                        LabeledContent("Python", value: settings.python)
                        LabeledContent("Acceso remoto", value: settings.remote?.user ?? "Solo loopback")
                    } header: {
                        Text("Configuración")
                    } footer: {
                        Text("Se cambian en config.json de la Mac y requieren reiniciar el servidor.")
                    }
                    Section {
                        ForEach(settings.repos, id: \.self) { repo in
                            let live = console.live(repo) > 0
                            HStack {
                                Text(name(repo)).lineLimit(1)
                                Spacer()
                                if live { Text("con sesiones").font(.caption).foregroundStyle(Ink.muted) }
                            }
                            .swipeActions {
                                if !live { Button("Quitar", role: .destructive) { removing = repo } }
                            }
                        }
                        if settings.repos.isEmpty { Text("Solo el proyecto principal.").foregroundStyle(Ink.muted) }
                    } header: {
                        Text("Repos agregados")
                    } footer: {
                        Text("Desliza para quitar. Un repo con sesiones abiertas no se puede quitar; la carpeta no se borra.")
                    }
                    Section {
                        ForEach($agents) { $agent in
                            HStack {
                                TextField("nombre", text: $agent.name).frame(width: 90)
                                TextField("comando y argumentos", text: $agent.command).font(.body.monospaced())
                            }
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                        }
                        .onDelete { agents.remove(atOffsets: $0) }
                        Button("Agente", systemImage: "plus") { agents.append(AgentRow()) }
                    } header: {
                        Text("Agentes")
                    } footer: {
                        Text("Cada agente abre una terminal en la Mac con este comando, con tus permisos. chat es fijo.")
                    }
                    Section {
                        Stepper(value: $relayAt, in: 50_000...1_000_000, step: 10_000) {
                            LabeledContent("Tokens", value: relayAt.formatted())
                        }
                    } header: {
                        Text("Relevo de contexto")
                    } footer: {
                        Text("Tokens antes de que un chat se releve a uno nuevo. Aplica a chats nuevos.")
                    }
                    Section {
                        Button("Guardar cambios") { Task { await save() } }.buttonStyle(PrimaryAction()).disabled(busy)
                        if saved { Text("Guardado en config.json").foregroundStyle(Ink.muted) }
                    }
                } else if console.server != nil, error == nil {
                    ProgressView()
                }
            }
            .listRowBackground(Ink.surface)
            .listRowSeparatorTint(Ink.border)
        }
        .consoleList()
        .navigationTitle("Ajustes")
        .task(id: console.server?.base) { await load() }
        .confirmationDialog("¿Quitar \(name(removing ?? "")) de la consola?", isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }), titleVisibility: .visible) {
            Button("Quitar", role: .destructive) {
                if let repo = removing { Task { await remove(repo) } }
            }
        }
    }

    private func name(_ path: String) -> String { (path as NSString).lastPathComponent }

    private func load() async {
        guard let server = console.server else { return }
        do {
            let loaded: ConsoleSettings = try await server.request("GET", "api/settings")
            settings = loaded
            agents = loaded.agents.sorted { $0.key < $1.key }.map { AgentRow(name: $0.key, command: $0.value.joined(separator: " ")) }
            relayAt = loaded.relayAt
            error = nil
        } catch {
            self.error = "No se pudo leer la configuración: \(error.localizedDescription)"
        }
    }

    /// Guarda, recarga y avisa al resto de la app; el servidor valida nombres y comandos.
    private func run(_ action: (Server) async throws -> Void) async {
        guard let server = console.server else { return }
        busy = true
        saved = false
        defer { busy = false }
        do {
            try await action(server)
            await load()
            await console.load()
            saved = true
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func save() async {
        let names = agents.map { $0.name.trimmingCharacters(in: .whitespaces) }
        guard Set(names).count == names.count else {
            error = "Hay dos agentes con el mismo nombre."
            return
        }
        // shortcut: el comando se parte por espacios, sin comillas; un argumento con espacios se edita en config.json
        let patch = Patch(
            agents: Dictionary(uniqueKeysWithValues: zip(names, agents.map { $0.command.split(whereSeparator: \.isWhitespace).map(String.init) })),
            relayAt: relayAt
        )
        await run { let _: Empty = try await $0.request("PUT", "api/settings", body: patch) }
    }

    private func remove(_ repo: String) async {
        await run { let _: Empty = try await $0.request("DELETE", "api/repos", body: ["repo": repo]) }
    }
}

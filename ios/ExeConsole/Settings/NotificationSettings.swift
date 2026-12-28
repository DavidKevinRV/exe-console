import SwiftUI

struct NoticePreferences: Codable, Equatable {
    var enabled = false
    var question = true
    var permission = true
    var finished = true
    var error = true
    var subagent = false
    var review = true
    var phase = false
    var done = true
    var blocked = true
    var muteOpen = true
    var preview = false
}

struct NoticeResponse: Decodable {
    let linked: Bool?
    let preferences: NoticePreferences?
    let code: String?
    let type: String?
    let repo: String?
    let id: String?
}

extension Server {
    private struct NoticeRequest: Encodable {
        let device: UUID
        let preferences: NoticePreferences?
        let ref: String?
        let id: String?
        let token: UUID?
    }

    func notices(_ action: String, preferences: NoticePreferences? = nil, ref: String? = nil,
                 id: String? = nil, token: UUID? = nil) async throws -> NoticeResponse {
        guard let connection = WidgetConnection.read(), connection.base == base else {
            throw ServerError(errorDescription: "Vuelve a conectar la Mac para vincular los avisos.")
        }
        let request = NoticeRequest(device: connection.pairing, preferences: preferences, ref: ref, id: id, token: token)
        return try await self.request("POST", "api/notifications/" + action, body: request)
    }

    // La presencia vence en la Mac aunque iOS suspenda la app antes del último POST.
    func trackVisibleChat(_ id: String) async {
        guard UserDefaults.standard.bool(forKey: "muteVisibleChat") else { return }
        let token = UUID()
        while !Task.isCancelled {
            _ = try? await notices("focus", id: id, token: token)
            try? await Task.sleep(for: .seconds(20))
        }
        Task { _ = try? await notices("focus", token: token) }
    }

    func notificationRoute(_ ref: String) async throws -> WidgetRoute {
        let response = try await notices("resolve", ref: ref)
        guard let connection = WidgetConnection.read(), connection.base == base,
              let repo = response.repo, let id = response.id, let type = response.type,
              type == "chat" || type == "prd" else {
            throw ServerError(errorDescription: "El aviso ya no está disponible.")
        }
        return WidgetRoute(type == "chat" ? .chat : .prd, repo: repo, id: id, pairing: connection.pairing)
    }
}

struct NotificationSettings: View {
    let server: Server
    @Environment(\.scenePhase) private var scene
    @State private var prefs = NoticePreferences()
    @State private var saved: NoticePreferences?
    @State private var linked = false
    @State private var busy = false
    @State private var code: String?
    @State private var error: String?
    @State private var sent = false
    @State private var confirm = false

    private var pendingKey: String { "pendingNotices." + server.base.absoluteString }

    private func request(_ action: String) async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        error = nil
        sent = false
        do {
            let cached = UserDefaults.standard.data(forKey: pendingKey).flatMap {
                try? JSONDecoder().decode(NoticePreferences.self, from: $0)
            }
            let pending = action == "preferences" ? prefs : action == "status" ? cached : nil
            if let pending {
                UserDefaults.standard.set(try JSONEncoder().encode(pending), forKey: pendingKey)
            }
            let result = try await server.notices(pending == nil ? action : "preferences", preferences: pending)
            if pending != nil { UserDefaults.standard.removeObject(forKey: pendingKey) }
            if let value = result.preferences {
                prefs = value
                saved = value
                UserDefaults.standard.set(value.enabled && value.muteOpen, forKey: "muteVisibleChat")
            }
            if let linked = result.linked { self.linked = linked }
            if action == "code" { code = result.code }
            if (linked && action != "code") || !prefs.enabled || action == "unlink" { code = nil }
            sent = action == "test"
        } catch {
            if let data = UserDefaults.standard.data(forKey: pendingKey),
               let local = try? JSONDecoder().decode(NoticePreferences.self, from: data) {
                saved = local
                prefs = local
            } else if saved == nil { saved = prefs }
            if action == "test", let status = try? await server.notices("status") { linked = status.linked ?? false }
            self.error = error.localizedDescription
        }
    }

    var body: some View {
        Form {
            Group {
                if let error {
                    Section {
                        Text(error == "no existe" ? "La Mac aún no tiene activado el servidor de notificaciones." : error)
                            .foregroundStyle(Ink.alert)
                        Text("Los cambios pendientes quedan en este dispositivo. Vuelve a esta pantalla con la Mac conectada para sincronizar.").font(.footnote).foregroundStyle(Ink.muted)
                        Button("Reintentar") { Task { await request("status") } }
                    }
                }
                if saved != nil {
                    Section {
                        Toggle("Recibir notificaciones", isOn: $prefs.enabled)
                        if prefs.enabled {
                            LabeledContent("Este dispositivo") {
                                StatusBadge(title: linked ? "Vinculado" : "Sin vincular", tone: linked ? Ink.ok : Ink.accent)
                            }
                        }
                    } footer: {
                        Text("Estos ajustes solo se aplican a este dispositivo. La Mac debe permanecer encendida y conectada.")
                    }
                    if prefs.enabled {
                        if error == nil && (!linked || code != nil) { setup }
                        Section("Chats") {
                            Toggle("Preguntas pendientes", isOn: $prefs.question)
                            Toggle("Solicitudes de permiso", isOn: $prefs.permission)
                            Toggle("Fin de turno", isOn: $prefs.finished)
                            Toggle("Errores", isOn: $prefs.error)
                            Toggle("Subagente terminado", isOn: $prefs.subagent)
                        }
                        Section("PRDs") {
                            Toggle("Listo para revisión", isOn: $prefs.review)
                            Toggle("Fase completada", isOn: $prefs.phase)
                            Toggle("PRD completado", isOn: $prefs.done)
                            Toggle("Bloqueos", isOn: $prefs.blocked)
                        }
                        Section {
                            Toggle("Silenciar el chat abierto", isOn: $prefs.muteOpen)
                            Toggle("Mostrar contenido", isOn: $prefs.preview)
                        } footer: {
                            Text("Si muestras el contenido, el nombre del proyecto y fragmentos de mensajes podrían verse en la pantalla bloqueada.")
                        }
                        if linked {
                            Section {
                                Button("Enviar aviso de prueba", systemImage: "bell.badge") { Task { await request("test") } }
                                if sent { Text("Apple aceptó el envío. Revisa los avisos de exe Avisos.").foregroundStyle(Ink.ok) }
                                Button("Volver a vincular") { Task { await request("code") } }
                                Button("Desvincular dispositivo", role: .destructive) { confirm = true }
                            }
                        }
                    }
                } else if error == nil { ProgressView() }
            }
            .listRowBackground(Ink.surface)
            .listRowSeparatorTint(Ink.border)
            .disabled(busy)
        }
        .consoleList()
        .navigationTitle("Notificaciones")
        .task { await request("status") }
        .onChange(of: scene) {
            if scene == .active && !busy { Task { await request("status") } }
        }
        .onChange(of: prefs) {
            if prefs != saved && !busy { Task { await request("preferences") } }
        }
        .confirmationDialog("¿Desvincular los avisos de este dispositivo?", isPresented: $confirm, titleVisibility: .visible) {
            Button("Desvincular", role: .destructive) { Task { await request("unlink") } }
        }
    }

    private var setup: some View {
        Section("Vinculación por Web Push") {
            Text("1. Abre el enlace en Safari. Pulsa Compartir y añade exe Avisos a la pantalla de inicio como app web.")
            Link(destination: server.url("alerts").appendingPathComponent("", isDirectory: true)) {
                Label("Abrir exe Avisos", systemImage: "safari")
            }
            Text("2. Genera el código y escríbelo en exe Avisos desde la pantalla de inicio. Permite las notificaciones.")
            Button(code == nil ? "Generar código" : "Generar otro código") { Task { await request("code") } }
            if let code {
                Text(code).font(.title2.monospaced().bold()).tracking(3).textSelection(.enabled)
                Text("Válido durante 10 minutos.").font(.caption).foregroundStyle(Ink.muted)
                Button("Comprobar vinculación") { Task { await request("status") } }
            }
        }
    }
}

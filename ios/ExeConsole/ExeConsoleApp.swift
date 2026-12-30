import SwiftUI

@main
struct ExeConsoleApp: App {
    var body: some Scene {
        WindowGroup {
            RootView()
                .tint(Ink.accent)
                .preferredColorScheme(.dark)
        }
    }
}

/// Chat recién creado desde un feature: se abre con `draft` escrito en la caja.
struct NewChat: Hashable {
    let session: Session
    let draft: String
}

/// Lo que muestra el panel de detalle: las sesiones de un repo o Settings.
enum Pane: Hashable {
    case repo(String)
    case settings
}

struct RootView: View {
    @Environment(\.scenePhase) private var scene
    @State private var wasInBackground = false
    @AppStorage("server") private var address = ""
    @State private var console = Console()
    @Namespace private var transitions
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var pane: Pane?
    @State private var path = NavigationPath()
    @State private var editing = false
    @State private var scanning = false
    @State private var destination: WidgetRoute?
    @State private var compactColumn: NavigationSplitViewColumn = .sidebar
    @State private var pendingPath: NavigationPath?
    @State private var routeError: String?

    private func openWidget(_ route: WidgetRoute) async {
        defer { if destination == route { destination = nil } }
        guard let connection = WidgetConnection.read(), connection.pairing == route.pairing,
              let server = console.server, connection.base == server.base else {
            routeError = "Actualiza la conexión y vuelve a abrir el enlace."
            return
        }
        do {
            let state: ConsoleState = try await server.request("GET", "api/state", query: ["repo": route.repo])
            guard !Task.isCancelled, server.base == console.server?.base else { return }
            guard state.repos.contains(route.repo), state.repo == route.repo else {
                routeError = "El repositorio ya no está disponible."
                return
            }
            console.repo = route.repo
            console.state = state
            console.offline = false
            console.error = nil
            path = NavigationPath()
            pane = .repo(route.repo)
            compactColumn = .detail
            var target = NavigationPath()
            switch route.action {
            case .project: break
            case .new:
                guard let session = await console.create(agent: "chat") else { return }
                target.append(session)
            case .chat:
                guard let chat = console.sessions.first(where: { $0.agent == "chat" && $0.alive && $0.id == route.id }) else {
                    routeError = "El chat ya no está activo."
                    return
                }
                target.append(chat)
            case .prd:
                guard let feature = state.features.first(where: { $0.mode == "prd" && $0.feature == route.id }) else {
                    routeError = "El PRD ya no está disponible."
                    return
                }
                target.append(feature)
            }
            if !Task.isCancelled, pane == .repo(route.repo), !target.isEmpty { pendingPath = target }
        } catch {
            if !Task.isCancelled { routeError = error.localizedDescription }
        }
    }

    /// execonsole://pair?server=https://<mac>.ts.net — solo https: el acceso va por Tailscale Serve.
    private func pair(_ url: URL) {
        guard url.scheme == "execonsole", url.host == "pair",
              let server = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "server" })?.value,
              let parsed = Server(server), parsed.base.scheme == "https" else {
            console.error = "Ese QR no es de exe-console."
            return
        }
        path = NavigationPath()
        address = parsed.base.absoluteString
    }

    private var repos: [String] { console.state?.repos ?? [] }

    var body: some View {
        // iPad: menú lateral fijo. iPhone: el menú es la primera pantalla y se entra a cada proyecto.
        NavigationSplitView(preferredCompactColumn: $compactColumn) {
            List(selection: $pane) {
                Group {
                    if console.offline {
                        VStack(alignment: .leading, spacing: 10) {
                            Label("No se encuentra tu Mac", systemImage: "wifi.exclamationmark").font(.headline)
                            Text("Verifica que la VPN de Tailscale esté encendida en este iPhone.")
                                .font(.footnote).foregroundStyle(Ink.muted)
                            Label("Reconectando automáticamente…", systemImage: "arrow.clockwise")
                                .font(.caption).foregroundStyle(Ink.muted)
                        }
                        .padding(.vertical, 6)
                    }
                    if let error = console.error {
                        Text(error).foregroundStyle(Ink.alert).font(.footnote)
                    }
                    if console.server == nil {
                        VStack(alignment: .leading, spacing: 12) {
                            ConsoleIcon(icon: "desktopcomputer", color: Ink.accent)
                            Text("Conecta tu Mac").font(.title2.weight(.semibold))
                            Text("Abre «Emparejar dispositivo móvil» en exe-console y escanea el código QR.")
                                .foregroundStyle(Ink.muted)
                                .fixedSize(horizontal: false, vertical: true)
                            Button { scanning = true } label: {
                                Label("Escanear QR de la Mac", systemImage: "qrcode.viewfinder")
                                    .frame(maxWidth: .infinity)
                            }
                            .buttonStyle(PrimaryAction())
                            Button { editing = true } label: {
                                Text("Escribir servidor a mano")
                                    .foregroundStyle(Ink.muted)
                                    .frame(maxWidth: .infinity, minHeight: 44)
                                    .panel(Ink.raised, radius: 7)
                            }
                            .buttonStyle(Tactile())
                        }
                        .padding(.vertical, 10)
                    } else if console.state == nil, console.error == nil, !console.offline {
                        ProgressView()
                    }
                    if console.state != nil {
                        if !console.offline, let host = console.server?.base.host {
                            Section { ProjectSummary(sessions: console.state?.sessions ?? [], host: host) }
                        }
                        Section("Activos") {
                            ForEach(repos.filter { console.live($0) > 0 }, id: \.self) { repo in
                                NavigationLink(value: Pane.repo(repo)) { RepoRow(repo: repo, live: console.live(repo), waiting: console.waiting(repo)) }
                            }
                            if !repos.contains(where: { console.live($0) > 0 }) {
                                Text("Ningún proyecto con sesiones abiertas.").foregroundStyle(Ink.muted).font(.footnote)
                            }
                        }
                        let idle = repos.filter { console.live($0) == 0 }
                        if !idle.isEmpty {
                            Section("Repositorios") {
                                ForEach(idle, id: \.self) { repo in
                                    NavigationLink(value: Pane.repo(repo)) { RepoRow(repo: repo, live: 0, waiting: false) }
                                }
                            }
                        }
                    }
                }
                .listRowBackground(Ink.surface)
                .listRowSeparatorTint(Ink.border)
            }
            .consoleList()
            .refreshable { await console.load() }
            .navigationTitle("Proyectos")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Ajustes", systemImage: "gearshape") {
                        path = NavigationPath()
                        pane = .settings
                        compactColumn = .detail
                    }
                    .labelStyle(.iconOnly)
                }
            }
        } detail: {
            NavigationStack(path: $path) {
                Group {
                    switch pane {
                    case .settings:
                        SettingsView(console: console, scanning: $scanning, editing: $editing)
                    case .repo:
                        sessionList
                            // En un arranque en frío, esperar a que exista la columna de detalle.
                            .task(id: pendingPath) {
                                if let pendingPath {
                                    path = pendingPath
                                    self.pendingPath = nil
                                }
                            }
                    case nil:
                        ContentUnavailableView("Elige un proyecto", systemImage: "folder")
                    }
                }
                .navigationDestination(for: Feature.self) { feature in
                    // la versión vigente: el SSE "flow" recarga el estado mientras está abierta
                    let current = console.features.first { $0.feature == feature.feature } ?? feature
                    FeatureView(feature: current) {
                        if let session = await console.create(agent: "chat") { path.append(NewChat(session: session, draft: current.chatDraft)) }
                    }
                }
                .navigationDestination(for: ChatHistory.self) { history in
                    HistoryView(server: console.server!, repo: history.repo) { id in
                        if let session = await console.create(agent: "chat", resume: id) { path.append(session) }
                    }
                }
                .navigationDestination(for: NewChat.self) { new in
                    ChatView(server: console.server!, session: new.session, draft: new.draft)
                }
                .navigationDestination(for: Session.self) { session in
                    if session.agent == "chat" {
                        ChatView(server: console.server!, session: session)
                            .sessionTransition(id: session.id, namespace: transitions, enabled: !reduced && console.sessions.contains(where: { $0.id == session.id }))
                    } else {
                        TerminalScreen(server: console.server!, session: session, sessions: console.sessions)
                    }
                }
            }
        }
        .environment(console)
        .onChange(of: pane) {
            if case .repo(let repo) = pane, repo == console.repo { return }
            path = NavigationPath()
            if case .repo(let repo) = pane { Task { await console.select(repo: repo) } }
        }
        .onAppear { console.connect(Server(address)) }
        .onChange(of: scene) {
            if scene == .background { wasInBackground = true }
            if scene == .active && wasInBackground {
                wasInBackground = false
                console.resumeEvents()
            }
        }
        .onChange(of: address) { console.connect(Server(address)) }
        // QR de la Mac: execonsole://pair?server=https://<mac>.ts.net
        .onOpenURL { url in
            if url.scheme == "execonsole", url.host == "alert",
               let ref = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "ref" })?.value,
               let server = Server(address) {
                Task {
                    do {
                        let route = try await server.notificationRoute(ref)
                        guard console.server?.base == server.base else { return }
                        editing = false
                        scanning = false
                        pendingPath = nil
                        destination = route
                    } catch { routeError = error.localizedDescription }
                }
            } else if let route = WidgetRoute(url) {
                editing = false
                scanning = false
                pendingPath = nil
                destination = route
            } else { pair(url) }
        }
        .task(id: destination) {
            if let destination { await openWidget(destination) }
        }
        .alert("No se pudo abrir el enlace", isPresented: Binding(
            get: { routeError != nil }, set: { if !$0 { routeError = nil } }
        )) {} message: { Text(routeError ?? "") }
        .sheet(isPresented: $scanning) { ScannerSheet { if let url = URL(string: $0) { pair(url) } } }
        .sheet(isPresented: $editing) { ServerSheet(address: $address) }
    }

    private var sessionList: some View {
        List {
            Group {
                if let error = console.error {
                    Text(error).foregroundStyle(Ink.alert).font(.footnote)
                }
                if let server = console.server, let repo = console.state?.repo, repo == console.repo {
                    BranchControl(server: server, repo: repo)
                        .id(repo)
                }
                if console.state != nil {
                    Section("PRDs y tareas") {
                        ForEach(console.features, id: \.feature) { feature in
                            NavigationLink(value: feature) { FeatureRow(feature: feature) }
                        }
                        if console.features.isEmpty {
                            Text("Aún no hay features. Abre una sesión y escribe /flow.").foregroundStyle(Ink.muted).font(.footnote)
                        }
                    }
                }
                Section("Sesiones") {
                    ForEach(console.sessions) { session in
                        Group {
                            if session.agent == "chat", session.alive, let server = console.server {
                                LiveChatLink(server: server, session: session,
                                             open: { path.append(session) },
                                             close: { Task { await console.close(session) } })
                            } else {
                                NavigationLink(value: session) { SessionRow(session: session) }
                            }
                        }
                        .matchedTransitionSource(id: session.id, in: transitions)
                        .swipeActions {
                            Button("Cerrar", role: .destructive) { Task { await console.close(session) } }
                        }
                    }
                    if console.state != nil, console.sessions.isEmpty {
                        Text("Sin sesiones en este repo. Abre una con +.").foregroundStyle(Ink.muted)
                    }
                }
            }
            .listRowBackground(Ink.surface)
            .listRowSeparatorTint(Ink.border)
        }
        .consoleList()
        .refreshable { await console.load() }
        .navigationTitle(console.state.map { ($0.repo as NSString).lastPathComponent } ?? "exe")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                if let repo = console.state?.repo {
                    NavigationLink(value: ChatHistory(repo: repo)) { Image(systemName: "clock.arrow.circlepath") }
                        .accessibilityLabel("Chats anteriores")
                }
            }
            ToolbarItem(placement: .topBarTrailing) {
                Menu {
                    ForEach(console.state?.agents ?? [], id: \.self) { agent in
                        Button(agent) {
                            Task { if let session = await console.create(agent: agent) { path.append(session) } }
                        }
                    }
                } label: {
                    Image(systemName: "plus")
                }
                .disabled(console.state == nil)
            }
        }
    }
}

struct ServerSheet: View {
    @Binding var address: String
    @State private var draft = ""
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Form {
                Group {
                    Section {
                        TextField("mac.tu-tailnet.ts.net", text: $draft)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .keyboardType(.URL)
                    } footer: {
                        Text("El nombre de tu Mac en Tailscale (tailscale serve). Tailscale debe estar activo en este iPhone.")
                    }
                }
                .listRowBackground(Ink.surface)
                .listRowSeparatorTint(Ink.border)
            }
            .consoleList()
            .navigationTitle("Servidor")
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Guardar") {
                        address = draft
                        dismiss()
                    }
                    .disabled(Server(draft) == nil)
                }
                ToolbarItem(placement: .cancellationAction) { Button("Cancelar") { dismiss() } }
            }
            .onAppear { draft = address }
        }
    }
}

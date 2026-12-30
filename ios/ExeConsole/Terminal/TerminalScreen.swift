import SwiftUI
import SwiftTerm

struct TerminalScreen: View {
    let server: Server
    let session: Session
    let sessions: [Session]
    @State private var selected: String?
    @State private var full = false

    var body: some View {
        let current = selected ?? session.id
        TerminalWorkspace(server: server, id: current, alive: sessions.first { $0.id == current }?.alive ?? session.alive, full: $full)
            .id(current)
            .navigationTitle(current)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar(full ? .hidden : .visible, for: .navigationBar)
            .toolbar {
                ToolbarItem(placement: .principal) {
                    Menu {
                        ForEach(sessions.filter { $0.agent != "chat" && $0.alive }) { terminal in
                            Button(terminal.id, systemImage: current == terminal.id ? "checkmark" : "terminal") {
                                selected = terminal.id
                            }
                        }
                    } label: {
                        HStack(spacing: 5) {
                            Text(current).font(.subheadline.monospaced().bold()).lineLimit(1)
                            Image(systemName: "chevron.down").font(.caption2)
                        }
                    }
                }
            }
    }
}

private struct TerminalWorkspace: View {
    let server: Server
    let id: String
    let alive: Bool
    @Binding var full: Bool
    @State private var controls = TerminalControls()
    @Environment(\.scenePhase) private var scene
    @State private var query = ""
    @State private var searching = false
    @State private var preferences = false
    @FocusState private var searchFocus: Bool
    @Environment(\.accessibilityReduceMotion) private var reduced
    @Environment(\.verticalSizeClass) private var vertical

    var body: some View {
        VStack(spacing: 0) {
            if searching { searchBar }
            if controls.connection.retrying || !alive {
                HStack {
                    if alive { ProgressView().controlSize(.small) }
                    Text(alive ? "Reconectando a la Mac…" : "La sesión terminó")
                    Spacer()
                }
                .font(.caption).foregroundStyle(Ink.muted).padding(8)
            }
            TerminalHost(controls: controls)
                .padding(.horizontal, 4)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .overlay(alignment: .bottomTrailing) {
                    if !controls.atEnd {
                        Button { controls.view?.scroll(toPosition: 1) } label: {
                            Image(systemName: "arrow.down.to.line").frame(width: 44, height: 44).background(Ink.raised, in: Circle())
                        }.accessibilityLabel("Ir al final").padding(8)
                    }
                }
                .overlay(alignment: .topTrailing) {
                    if full {
                        Button { full = false } label: {
                            Image(systemName: "arrow.down.right.and.arrow.up.left").frame(width: 40, height: 40)
                                .background(.ultraThinMaterial, in: Circle())
                        }.accessibilityLabel("Salir de pantalla completa").padding(6)
                    }
                }
            if !full && !searching && !(vertical == .compact && controls.focused) {
                HStack(spacing: 7) {
                    Circle().fill(controls.connection.connected ? Ink.ok : Ink.accent)
                        .frame(width: 7, height: 7)
                    Text(!alive ? "Finalizada" : controls.connection.connected ? controls.dimensions : "Conectando")
                    Spacer()
                    Button { controls.resize(controls.fontSize - 1) } label: { Image(systemName: "minus").frame(width: 36, height: 36) }
                        .accessibilityLabel("Reducir texto")
                    Text("\(Int(controls.fontSize)) pt").contentTransition(.numericText())
                    Button { controls.resize(controls.fontSize + 1) } label: { Image(systemName: "plus").frame(width: 36, height: 36) }
                        .accessibilityLabel("Aumentar texto")
                    Button { controls.view?.paste(nil) } label: { Image(systemName: "doc.on.clipboard").frame(width: 38, height: 36) }
                        .accessibilityLabel("Pegar")
                }
                .font(.caption.monospaced()).foregroundStyle(Ink.muted)
                .buttonStyle(Tactile()).padding(.horizontal, 12).background(Ink.surface)
            }
            if controls.focused && !searching {
                TerminalKeyboard(controls: controls)
            }
        }
        .onChange(of: scene, initial: true) { syncConnection() }
        .onChange(of: alive) { syncConnection() }
        .onDisappear { controls.connection.close() }
        .background(Ink.bg.ignoresSafeArea())
        .animation(reduced ? nil : .easeInOut(duration: 0.18), value: searching)
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                Button {
                    if controls.focused { _ = controls.view?.resignFirstResponder() }
                    else { finishSearch() }
                } label: {
                    Image(systemName: controls.focused ? "keyboard.chevron.compact.down" : "keyboard")
                        .contentTransition(.symbolEffect(.replace))
                }.accessibilityLabel(controls.focused ? "Ocultar teclado" : "Mostrar teclado")
                Menu {
                    Button("Buscar", systemImage: "magnifyingglass") {
                        _ = controls.view?.resignFirstResponder()
                        searching = true
                        searchFocus = true
                    }
                    Button("Pantalla completa", systemImage: "arrow.up.left.and.arrow.down.right") { full = true }
                    Button("Teclado y terminal", systemImage: "keyboard") {
                        _ = controls.view?.resignFirstResponder()
                        preferences = true
                    }
                    Button("Seleccionar todo", systemImage: "selection.pin.in.out") { controls.view?.selectAll(nil) }
                    Button("Copiar selección", systemImage: "doc.on.doc") {
                        if controls.view?.hasActiveSelection == true { controls.view?.copy(nil) }
                    }
                    Button("Pegar", systemImage: "doc.on.clipboard") { controls.view?.paste(nil) }
                } label: { Image(systemName: "ellipsis") }.accessibilityLabel("Opciones de terminal")
            }
        }
        .sheet(isPresented: $preferences, onDismiss: {
            controls.resize(UserDefaults.standard.object(forKey: "terminalSize") as? Double ?? 13)
            finishSearch()
        }) {
            NavigationStack {
                TerminalPreferences()
                    .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Listo") { preferences = false } } }
            }.preferredColorScheme(.dark)
        }
        .alert("¿Pegar varias líneas?", isPresented: Binding(
            get: { controls.pasteRequest != nil }, set: { if !$0 { controls.pasteRequest = nil } }
        ), presenting: controls.pasteRequest) { text in
            Button("Pegar") { controls.view?.pasteText(text) }
            Button("Cancelar", role: .cancel) {}
        } message: { text in
            Text("La terminal podría ejecutar comandos.\n\n" + String(text.prefix(240)))
        }
    }

    private func syncConnection() {
        if scene == .background || !alive {
            controls.connection.close()
        } else if scene == .active {
            controls.connection.open(server, id: id) { [weak controls] text, first in
                controls?.receive?(text, first)
            }
        }
    }

    private func finishSearch() {
        searching = false
        searchFocus = false
        controls.view?.clearSearch()
        query = ""
        _ = controls.view?.becomeFirstResponder()
    }

    private var searchBar: some View {
        HStack {
            TextField("Buscar en la terminal", text: $query).focused($searchFocus)
                .autocorrectionDisabled().textInputAutocapitalization(.never)
                .onSubmit { controls.find(query, forward: true) }
                .onChange(of: query) { controls.find(query, forward: false) }
            Text(controls.matches).font(.caption.monospacedDigit())
            Button { controls.find(query, forward: false) } label: { Image(systemName: "chevron.up").frame(width: 32, height: 44) }.accessibilityLabel("Anterior")
            Button { controls.find(query, forward: true) } label: { Image(systemName: "chevron.down").frame(width: 32, height: 44) }.accessibilityLabel("Siguiente")
            Button { finishSearch() } label: { Image(systemName: "xmark").frame(width: 32, height: 44) }.accessibilityLabel("Cerrar búsqueda")
        }.padding(.horizontal).background(Ink.raised)
    }
}

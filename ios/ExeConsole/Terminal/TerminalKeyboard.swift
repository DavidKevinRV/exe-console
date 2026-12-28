import SwiftUI
import SwiftTerm

struct TerminalKeyboard: View {
    let controls: TerminalControls
    @State private var panel = KeyPanel.main
    @AppStorage("terminalCompact") private var compact = false
    @AppStorage("terminalCommands") private var commands = KeyPanel.defaultCommands
    @Environment(\.accessibilityReduceMotion) private var reduced
    @Environment(\.verticalSizeClass) private var vertical
    @Namespace private var indicator
    private var short: Bool { vertical == .compact }
    private var collapsed: Bool { compact && panel == .main }
    private var rows: [[String]] {
        if collapsed { return [["Esc","Tab","Ctrl","Alt","←","↑","↓","→","…"]] }
        let keys = panel.rows(commands)
        return short ? [keys.flatMap { $0 }] : keys.filter { !$0.isEmpty }
    }

    var body: some View {
        VStack(spacing: 4) {
            if !collapsed && !short {
                HStack(spacing: 2) {
                    ForEach(KeyPanel.allCases, id: \.self) { choice in
                        Button { panel = choice } label: {
                            Group {
                                if choice == panel { Text(choice.rawValue).font(.caption.bold()).lineLimit(1).minimumScaleFactor(0.7) }
                                else { Image(systemName: choice.icon).font(.subheadline) }
                            }
                            .foregroundStyle(choice == panel ? Ink.accent : Ink.muted)
                            .frame(maxWidth: .infinity, minHeight: short ? 28 : 34)
                            .background {
                                if panel == choice {
                                    RoundedRectangle(cornerRadius: 8).fill(Ink.accent.opacity(0.13))
                                        .matchedGeometryEffect(id: "panel", in: indicator)
                                }
                            }.contentShape(Rectangle())
                        }
                        .accessibilityLabel(choice.rawValue)
                        .accessibilityAddTraits(choice == panel ? .isSelected : [])
                    }
                    Button { compact = true; panel = .main } label: {
                        Image(systemName: "chevron.down").frame(width: 36, height: short ? 28 : 34)
                    }.accessibilityLabel("Compactar teclas")
                }
            }
            VStack(spacing: 5) {
                ForEach(Array(rows.enumerated()), id: \.offset) { _, keys in
                    HStack(spacing: 4) {
                        if short && !collapsed {
                            Menu {
                                ForEach(KeyPanel.allCases, id: \.self) { choice in
                                    Button(choice.rawValue, systemImage: choice.icon) { panel = choice }
                                }
                                Button("Compactar teclas", systemImage: "chevron.down") { compact = true; panel = .main }
                            } label: {
                                Image(systemName: panel.icon).foregroundStyle(Ink.accent)
                                    .frame(width: 40, height: 34)
                                    .background(Ink.accent.opacity(0.13), in: .rect(cornerRadius: 8))
                            }
                            .accessibilityLabel("Panel de teclas")
                        }
                        ForEach(Array(keys.enumerated()), id: \.offset) { _, key in cap(key) }
                    }
                }
            }
            .id(panel)
            .transition(reduced ? .identity : .opacity.combined(with: .offset(y: 4)))
            .contentShape(Rectangle())
            .simultaneousGesture(DragGesture(minimumDistance: 28).onEnded { value in
                guard abs(value.translation.width) > abs(value.translation.height) else { return }
                let all = KeyPanel.allCases
                let next = (all.firstIndex(of: panel) ?? 0) + (value.translation.width < 0 ? 1 : -1)
                if all.indices.contains(next) { panel = all[next] }
            })
        }
        .buttonStyle(Tactile())
        .padding(.horizontal, 6).padding(.vertical, 5)
        .background(Ink.surface)
        .overlay(alignment: .top) { Rectangle().fill(Ink.border).frame(height: 1) }
        .animation(reduced ? nil : .snappy(duration: 0.22), value: panel)
        .animation(reduced ? nil : .snappy(duration: 0.22), value: compact)
    }

    private func cap(_ key: String) -> some View {
        let command = panel == .commands
        let mode: TerminalControls.Modifier = command ? .off : key == "Ctrl" ? controls.control : key == "Alt" ? controls.alt : .off
        return Button {
            if command {
                let printable = key.components(separatedBy: .controlCharacters).joined()
                controls.view?.pasteText(printable)
            }
            else if key == "…" { compact = false }
            else { controls.press(key) }
        } label: {
            Text(verbatim: panel == .shortcuts ? key.replacingOccurrences(of: "^", with: "Ctrl+") : key)
                .font(.system(size: command ? 13 : key.count == 1 ? 18 : 14, weight: .medium, design: .monospaced))
                .minimumScaleFactor(0.65).lineLimit(1)
                .foregroundStyle(mode != .off ? Ink.onAccent : key == "…" ? Ink.accent : Ink.text)
                .frame(maxWidth: .infinity, minHeight: short ? 34 : 42)
                .background(mode != .off ? Ink.accent : Ink.border, in: .rect(cornerRadius: 8))
                .overlay(alignment: .topTrailing) {
                    if mode == .locked { Image(systemName: "lock.fill").font(.system(size: 8)).foregroundStyle(Ink.onAccent).padding(3) }
                }.contentShape(Rectangle())
        }
        .buttonRepeatBehavior(!command && TerminalKeys.repeats.contains(key) ? .enabled : .disabled)
        .accessibilityLabel(key == "…" ? "Expandir teclas" : panel == .shortcuts ? key.replacingOccurrences(of: "^", with: "Ctrl+") : key)
        .accessibilityValue(mode == .locked ? "Bloqueado" : mode == .once ? "Activo" : "")
    }
}

struct TerminalPreferences: View {
    @AppStorage("terminalCompact") private var compact = false
    @AppStorage("terminalCommands") private var commands = KeyPanel.defaultCommands
    @AppStorage("terminalSize") private var size = 13.0
    @AppStorage("feedback") private var feedback = true
    var body: some View {
        Form {
            Section {
                Toggle("Teclado compacto", isOn: $compact)
                Toggle("Respuesta háptica", isOn: $feedback)
                Stepper("Texto de la terminal · \(Int(size)) pt", value: $size, in: 9...24)
            } footer: {
                Text("Toca Ctrl o Alt una vez para la siguiente tecla y dos veces para bloquear. Desliza sobre las teclas para cambiar de panel.")
            }.listRowBackground(Ink.surface)
            Section {
                TextEditor(text: $commands)
                    .font(.body.monospaced()).frame(minHeight: 172)
                    .autocorrectionDisabled().textInputAutocapitalization(.never)
                Button("Restaurar comandos") { commands = KeyPanel.defaultCommands }
            } header: { Text("Comandos rápidos") } footer: {
                Text("Escribe un comando por línea. Se muestran los primeros seis. Al tocar uno se inserta en la terminal sin pulsar Intro.")
            }.listRowBackground(Ink.surface)
        }.consoleList().navigationTitle("Teclado y terminal")
    }
}

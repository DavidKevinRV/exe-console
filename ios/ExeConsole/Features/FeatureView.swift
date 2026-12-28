import SwiftUI

// Features de flow.py, tal como los entrega GET /api/state (la lista ya trae el detalle completo).
// Solo lectura, salvo «Nuevo chat». Notas e historial siguen solo en la web.

struct Feature: Decodable, Hashable {
    let feature: String
    let mode: String // prd | quick
    let state: String
    let summary: String?
    let goals: [String]
    let nonGoals: [String]
    let prd: String?
    let ticket: String?
    let phases: [Phase]
    let notes: [Note]

    enum CodingKeys: String, CodingKey {
        case feature, mode, state, summary, goals, prd, ticket, phases, notes
        case nonGoals = "non_goals"
    }
}

struct Phase: Decodable, Hashable {
    let id: String
    let title: String
    let ticket: String?
    let state: String
    let tasks: [FlowTask]
}

struct FlowTask: Decodable, Hashable {
    let id: String
    let title: String
    let state: String
    let files: [String]
    let dependsOn: [String]
    let summary: String?

    enum CodingKeys: String, CodingKey {
        case id, title, state, files, summary
        case dependsOn = "depends_on"
    }
}

struct Note: Decodable, Hashable {
    let id: Int
    let scope: String
    let state: String // abierta | aplicada | descartada
}

/// Copia de src/lib/states.js: etiqueta y tono de cada estado. Un estado nuevo se ve con su nombre crudo.
enum FlowState {
    private static let states: [String: [String: (String, Color)]] = [
        "feature": [
            "triage": ("Triage", Ink.muted), "drafting_prd": ("Redactando PRD", Ink.active), "prd_ready": ("PRD listo", Ink.accent),
            "in_progress": ("En curso", Ink.active), "done": ("Terminado", Ink.ok),
        ],
        "phase": [
            "pending": ("Pendiente", Ink.muted), "specifying": ("Specs", Ink.active), "reviewing": ("Revisión del arquitecto", Ink.review),
            "implementing": ("Implementando", Ink.active), "testing": ("Tests", Ink.active), "code_review": ("Revisión de código", Ink.review),
            "awaiting_commit": ("Esperando commit", Ink.accent), "completed": ("Completada", Ink.ok),
            "blocked": ("Te necesita", Ink.alert), "escalated": ("Escalada", Ink.alert),
        ],
        "task": [
            "pending": ("Pendiente", Ink.muted), "spec_drafted": ("Spec redactado", Ink.active), "spec_approved": ("Spec con VoBo", Ink.review),
            "implementing": ("Implementando", Ink.active), "integrated": ("Integrada", Ink.active), "done": ("Hecha", Ink.ok),
            "parked": ("Estacionada", Ink.alert),
        ],
    ]
    static let featureSteps = ["triage", "drafting_prd", "prd_ready", "in_progress", "done"]

    static func label(_ kind: String, _ state: String) -> String { states[kind]?[state]?.0 ?? state }
    static func tone(_ kind: String, _ state: String) -> Color { states[kind]?[state]?.1 ?? Ink.muted }
}

extension Feature {
    /// Lo que espera una acción tuya, o nil (needsYou de states.js).
    var needsYou: String? {
        if let phase = phases.first(where: { ["blocked", "escalated", "awaiting_commit"].contains($0.state) }) {
            return "Phase \(phase.id): \(FlowState.label("phase", phase.state).lowercased())"
        }
        return state == "prd_ready" ? "PRD listo para revisar" : nil
    }

    /// Lo que se escribe (sin enviar) en el chat nuevo: el mismo /exe que ofrece la web, o una referencia al feature.
    var chatDraft: String {
        mode == "prd" && ["prd_ready", "in_progress"].contains(state) ? "/exe \(feature)" : "Sobre el feature `\(feature)`: "
    }

    func openNotes(_ scope: String? = nil) -> Int {
        notes.filter { $0.state == "abierta" && (scope == nil || $0.scope == scope) }.count
    }
}

/// Markdown en línea (`código`, **negritas**); si no se puede interpretar, el texto tal cual.
private func md(_ text: String) -> AttributedString {
    (try? AttributedString(markdown: text, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(text)
}

struct StateChip: View {
    let kind: String
    let state: String

    var body: some View {
        StatusBadge(title: FlowState.label(kind, state), tone: FlowState.tone(kind, state))
    }
}

struct FeatureRow: View {
    let feature: Feature

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack {
                Text(feature.feature).font(.body.weight(.medium)).lineLimit(2)
                Spacer()
                let tasks = feature.phases.flatMap(\.tasks)
                if !tasks.isEmpty {
                    let done = tasks.filter { $0.state == "done" }.count
                    Text("\(done)/\(tasks.count)").font(.caption.monospacedDigit()).foregroundStyle(Ink.muted)
                    ZStack {
                        Circle().stroke(Ink.border, lineWidth: 3)
                        Circle().trim(from: 0, to: Double(done)/Double(tasks.count))
                            .stroke(Ink.ok, style: .init(lineWidth: 3, lineCap: .round)).rotationEffect(.degrees(-90))
                    }.frame(width: 20, height: 20)
                }
            }
            HStack(spacing: 8) {
                StateChip(kind: "feature", state: feature.state)
                let notes = feature.openNotes()
                if notes > 0 { Text("\(notes) nota\(notes > 1 ? "s" : "")").font(.caption).foregroundStyle(Ink.muted) }
            }
            if let waiting = feature.needsYou { Text(waiting).font(.caption).foregroundStyle(Ink.accent) }
        }
    }
}

struct FeatureView: View {
    let feature: Feature
    let newChat: () async -> Void
    @State private var tab: String
    @State private var creating = false
    @State private var collapsed: Set<String> = []
    @Environment(\.accessibilityReduceMotion) private var reduced

    init(feature: Feature, newChat: @escaping () async -> Void) {
        self.feature = feature
        self.newChat = newChat
        _tab = State(initialValue: feature.phases.isEmpty ? "Resumen" : "Plan")
    }

    // el camino rápido no pasa por el PRD
    private var steps: [String] { feature.mode == "quick" ? FlowState.featureSteps.filter { !$0.contains("prd") } : FlowState.featureSteps }

    var body: some View {
        List {
            Group {
                Section {
                    HStack(spacing: 8) {
                        Text(feature.mode == "prd" ? "PRD" : "Rápido").font(.caption).foregroundStyle(Ink.muted)
                        if let ticket = feature.ticket { Text(ticket).font(.caption.monospaced()).foregroundStyle(Ink.muted) }
                    }
                    let now = steps.firstIndex(of: feature.state) ?? -1
                    VStack(alignment: .leading, spacing: 12) {
                        HStack {
                            StateChip(kind: "feature", state: feature.state)
                            Spacer()
                            Text("Paso \(max(1, now + 1)) de \(steps.count)").font(.caption.monospacedDigit()).foregroundStyle(Ink.muted)
                        }
                        HStack(spacing: 5) {
                            ForEach(steps.indices, id: \.self) { index in
                                Capsule().fill(index < now ? Ink.ok : index == now ? Ink.accent : Ink.border)
                                    .frame(height: 5)
                            }
                        }
                        .animation(reduced ? nil : .snappy, value: now)
                        DisclosureGroup("Etapas") {
                            ForEach(Array(steps.enumerated()), id: \.offset) { i, step in
                                Label(FlowState.label("feature", step), systemImage: i < now ? "checkmark.circle.fill" : i == now ? "largecircle.fill.circle" : "circle")
                                    .foregroundStyle(i == now ? Ink.accent : i < now ? Ink.ok : Ink.muted)
                                    .frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 3)
                            }
                        }
                    }.padding(.vertical, 5)
                    ConsoleTabs(choices: ["Resumen", "Plan"], selection: $tab)
                }
                if tab == "Resumen" { summary } else { plan }
            }
            .listRowBackground(Ink.surface)
            .listRowSeparatorTint(Ink.border)
        }
        .consoleList()
        .navigationTitle(feature.feature)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button {
                    creating = true
                    Task {
                        await newChat()
                        creating = false
                    }
                } label: {
                    Label("Nuevo chat", systemImage: "bubble.left.and.text.bubble.right")
                }
                .disabled(creating)
            }
        }
    }

    @ViewBuilder private var summary: some View {
        Section {
            if let text = feature.summary { Text(md(text)) } else { Text("Sin resumen todavía.").foregroundStyle(Ink.muted) }
        }
        if !feature.goals.isEmpty {
            Section("Qué se va a hacer") { ForEach(feature.goals, id: \.self) { Text(md($0)) } }
        }
        if !feature.nonGoals.isEmpty {
            Section("Qué no") { ForEach(feature.nonGoals, id: \.self) { Text(md($0)).foregroundStyle(Ink.muted) } }
        }
        if let prd = feature.prd {
            Section { Text(prd).font(.caption.monospaced()).foregroundStyle(Ink.muted) }
        }
    }

    @ViewBuilder private var plan: some View {
        if feature.phases.isEmpty {
            Section { Text("Las fases aparecen cuando el PRD queda guardado.").foregroundStyle(Ink.muted) }
        }
        ForEach(feature.phases, id: \.id) { phase in
            let done = phase.tasks.filter { $0.state == "done" }.count
            Section {
                Button {
                    withAnimation(reduced ? nil : .snappy(duration: 0.24)) {
                        if !collapsed.insert(phase.id).inserted { collapsed.remove(phase.id) }
                    }
                } label: {
                    HStack(spacing: 12) {
                        ProgressView(value: Double(done), total: Double(max(phase.tasks.count, 1))) {
                            HStack {
                                Text("\(done)/\(phase.tasks.count) tareas")
                                if let ticket = phase.ticket { Text(ticket).font(.caption.monospaced()) }
                            }
                            .font(.caption).foregroundStyle(Ink.muted)
                        }
                        .tint(Ink.ok)
                        .animation(reduced ? nil : .snappy, value: done)
                        Image(systemName: collapsed.contains(phase.id) ? "chevron.down" : "chevron.up")
                            .foregroundStyle(Ink.accent).font(.caption.bold())
                    }.frame(minHeight: 40).contentShape(Rectangle())
                }
                .buttonStyle(Tactile())
                .accessibilityHint(collapsed.contains(phase.id) ? "Mostrar tareas" : "Ocultar tareas")
                if !collapsed.contains(phase.id) {
                    ForEach(phase.tasks, id: \.id) { task in TaskRow(task: task, notes: feature.openNotes(task.id)) }
                }
            } header: {
                HStack(alignment: .firstTextBaseline) {
                    Text("Fase \(phase.id) · ").foregroundStyle(Ink.muted) + Text(md(phase.title))
                    Spacer()
                    if feature.mode == "prd" { StateChip(kind: "phase", state: phase.state) }
                }
                .textCase(nil)
            }
        }
    }
}

struct TaskRow: View {
    let task: FlowTask
    let notes: Int

    var body: some View {
        DisclosureGroup {
            VStack(alignment: .leading, spacing: 8) {
                field("Qué") { Text(md(task.title)) }
                if !task.files.isEmpty { field("Archivos") { ForEach(task.files, id: \.self) { Text(md($0)) } } }
                if !task.dependsOn.isEmpty { field("Depende de") { Text(task.dependsOn.joined(separator: ", ")).monospaced() } }
                if let summary = task.summary { field("Hecho") { Text(md(summary)) } }
            }
            .font(.footnote)
        } label: {
            VStack(alignment: .leading, spacing: 4) {
                HStack {
                    Text(task.id).font(.caption.monospaced()).foregroundStyle(Ink.muted)
                    StateChip(kind: "task", state: task.state)
                    if notes > 0 { Text("\(notes) nota\(notes > 1 ? "s" : "")").font(.caption).foregroundStyle(Ink.accent) }
                }
                Text(md(task.title)).font(.subheadline).lineLimit(2)
            }
        }
    }

    private func field(_ title: String, @ViewBuilder _ content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.caption).foregroundStyle(Ink.muted)
            content()
        }
    }
}

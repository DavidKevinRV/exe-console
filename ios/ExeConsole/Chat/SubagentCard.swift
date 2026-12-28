import SwiftUI

struct SubagentCard: View {
    let item: Item
    let agent: Subagent?
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var expanded = false

    private var status: (title: String, tone: Color) {
        switch agent?.state ?? item.state {
        case "running": ("En curso", Ink.active)
        case "ok", "completed": ("Completado", Ink.ok)
        case "failed", "error": ("Error", Ink.alert)
        case "stopped", "killed": ("Detenido", Ink.muted)
        default: (agent?.state ?? item.state ?? "Sin estado", Ink.muted)
        }
    }

    var body: some View {
        let data = item.detail.flatMap { try? JSONSerialization.jsonObject(with: Data($0.utf8)) as? [String: Any] }
        let role = data?["subagent_type"] as? String ?? agent?.name ?? "Agente"
        let title = data?["description"] as? String ?? agent?.description ?? data?["name"] as? String
        let prompt = data?["prompt"] as? String ?? agent?.items?.first(where: { $0.kind == "user" })?.text
        let tools = (agent?.items ?? []).filter { $0.kind == "tool" }
        VStack(alignment: .leading, spacing: 12) {
            Button { withAnimation(reduced ? nil : .snappy(duration: 0.28)) { expanded.toggle() } } label: {
                VStack(alignment: .leading, spacing: 8) {
                    HStack {
                        Image(systemName: "person.2.fill").foregroundStyle(status.tone)
                            .symbolEffect(.pulse, isActive: !reduced && (agent?.state ?? item.state) == "running")
                        Text(role).font(.caption.monospaced()).foregroundStyle(Ink.muted)
                        Spacer(minLength: 0)
                        StatusBadge(title: status.title, tone: status.tone).layoutPriority(1)
                        Image(systemName: expanded ? "chevron.up" : "chevron.down")
                            .font(.caption).foregroundStyle(Ink.faint)
                    }
                    Text(title.flatMap { $0.isEmpty ? nil : $0 } ?? "Tarea del agente")
                        .font(.subheadline.weight(.semibold))
                    if (agent?.state ?? item.state) == "running", let progress = agent?.summary ?? tools.last?.name {
                        Text(progress).font(.footnote).foregroundStyle(Ink.muted)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(Tactile())
            .accessibilityValue(expanded ? "Expandido" : "Contraído")

            if expanded {
                Divider().overlay(Ink.border)
                if let agent {
                    HStack {
                        Text(tools.count == 1 ? "1 acción" : "\(tools.count) acciones")
                        if let tokens = agent.tokens, tokens > 0 { Text("· \(tokens.formatted()) tokens") }
                    }
                    .font(.caption.monospacedDigit()).foregroundStyle(Ink.muted)
                }
                section("Resultado", item.result)
                section("Instrucciones", prompt ?? (data == nil ? item.detail : nil))
                if let entries = agent?.items, entries.contains(where: { $0.kind != "user" }) {
                    DisclosureGroup("Actividad") {
                        ForEach(entries) { entry in
                            if entry.kind == "tool" {
                                Label(entry.name ?? "Herramienta", systemImage: "wrench")
                                    .foregroundStyle(entry.state == "error" ? Ink.alert : Ink.muted)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                            } else if entry.kind != "user", let text = entry.text {
                                Text(text).textSelection(.enabled)
                            }
                        }
                    }
                    .font(.footnote)
                }
                if data != nil, let detail = item.detail {
                    DisclosureGroup("Datos originales") {
                        Text(detail).font(.caption.monospaced()).textSelection(.enabled)
                    }
                    .font(.footnote).foregroundStyle(Ink.muted)
                }
            }
        }
        .padding(12)
        .panel(Ink.surface, border: expanded ? status.tone.opacity(0.5) : Ink.border)
    }

    @ViewBuilder
    private func section(_ title: String, _ text: String?) -> some View {
        if let text, !text.isEmpty {
            VStack(alignment: .leading, spacing: 5) {
                Text(title).font(.caption.weight(.semibold)).foregroundStyle(Ink.muted)
                RichMessage(text: text)
            }
        }
    }
}

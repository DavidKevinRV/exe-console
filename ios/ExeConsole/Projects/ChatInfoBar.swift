import SwiftUI

struct BranchControl: View {
    let server: Server
    let repo: String
    @Environment(\.scenePhase) private var scene
    @State private var branch: String?

    private struct Response: Decodable { let branch: String }

    var body: some View {
        HStack(spacing: 7) {
            Image(systemName: "arrow.triangle.branch").foregroundStyle(Ink.accent)
            Text(branch.map { $0.isEmpty ? "Sin rama" : $0 } ?? "Rama —")
                .font(.caption.monospaced().weight(.medium))
                .lineLimit(1).truncationMode(.middle)
        }
        .foregroundStyle(Ink.text)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Rama de Git")
        .accessibilityValue(branch ?? "Sin datos")
        .task(id: scene) {
            guard scene == .active else { return }
            while !Task.isCancelled {
                let result: Response? = try? await server.request("GET", "api/branch", query: ["repo": repo])
                guard !Task.isCancelled else { return }
                branch = result?.branch
                try? await Task.sleep(for: .seconds(3))
            }
        }
    }
}

struct ContextGauge: View {
    let usage: ContextUsage
    let compact: Bool

    private var tone: Color {
        let ratio = Double(usage.total) / Double(max(1, usage.compactsAt ?? usage.max))
        return ratio >= 0.9 ? Ink.alert : ratio >= 0.75 ? Ink.accent : Ink.active
    }

    var body: some View {
        HStack(spacing: 6) {
            ZStack {
                Circle().stroke(Ink.border, lineWidth: 2.5)
                Circle().trim(from: 0, to: min(1, max(0, usage.fraction)))
                    .stroke(tone, style: StrokeStyle(lineWidth: 2.5, lineCap: .round))
                    .rotationEffect(.degrees(-90))
            }
            .frame(width: compact ? 12 : 21, height: compact ? 12 : 21)
            VStack(alignment: .leading, spacing: 1) {
                HStack(spacing: 4) {
                    if !compact { Text("Contexto").foregroundStyle(Ink.text) }
                    Text("\(usage.percent)%").foregroundStyle(tone).bold()
                }
                if !compact {
                    Text("\(short(usage.total)) / \(short(usage.max))")
                        .font(.caption2).foregroundStyle(Ink.muted)
                }
            }
        }
        .font(.caption.monospacedDigit())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Contexto usado, \(usage.percent)%")
    }

    private func short(_ count: Int) -> String {
        count < 1000 ? String(count) : String(format: "%.1fk", Double(count) / 1000)
    }
}

struct ChatInfoBar: View {
    let server: Server
    let session: Session
    @Environment(Console.self) private var console
    @State private var details = false

    var body: some View {
        HStack(spacing: 12) {
            BranchControl(server: server, repo: session.repo)
            Spacer(minLength: 0)
            if let usage = console.metrics[session.id]?.context, usage.max > 0 {
                Button { details = true } label: {
                    ContextGauge(usage: usage, compact: false)
                        .frame(minHeight: 44).contentShape(Rectangle())
                }
                .buttonStyle(Tactile())
                .layoutPriority(1)
                .sheet(isPresented: $details) {
                    VStack(alignment: .leading, spacing: 16) {
                        Text("Contexto usado · \(usage.percent)%").font(.headline)
                        ProgressView(value: min(1, max(0, usage.fraction))).tint(Ink.active)
                        LabeledContent("Tokens usados", value: usage.total.formatted())
                        LabeledContent("Capacidad", value: usage.max.formatted())
                        if let limit = usage.compactsAt, limit > 0 {
                            LabeledContent("Compactación automática", value: limit.formatted())
                        }
                    }
                    .monospacedDigit().padding(24)
                    .presentationDetents([.height(280), .medium])
                    .presentationDragIndicator(.visible)
                    .presentationBackground(Ink.surface)
                }
            } else {
                Text("Contexto —").font(.caption).foregroundStyle(Ink.muted)
            }
        }
        .frame(minHeight: 44).padding(.horizontal, 16)
        .background(Ink.surface)
        .overlay(alignment: .bottom) { Divider() }
    }
}

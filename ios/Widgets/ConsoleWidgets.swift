import SwiftUI
import WidgetKit
import AppIntents

@main
struct ConsoleWidgets: WidgetBundle {
    var body: some Widget {
        ChatsWidget()
        QuickWidget()
        PRDWidget()
    }
}

struct ChatsWidget: Widget {
    let kind = "console.chats"
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: kind, intent: ChatsConfig.self, provider: Provider<ChatsConfig>()) {
            BoardView(entry: $0, board: .chats)
        }
        .configurationDisplayName("Chats activos")
        .description("Ve qué chats necesitan tu respuesta y abre una conversación.")
        .supportedFamilies([.systemMedium, .systemLarge])
    }
}

struct QuickWidget: Widget {
    let kind = "console.quick"
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: kind, intent: QuickConfig.self, provider: Provider<QuickConfig>()) {
            BoardView(entry: $0, board: .shortcut)
        }
        .configurationDisplayName("Acceso al chat")
        .description("Crea un chat en tu proyecto o abre un chat favorito.")
        .supportedFamilies([.systemSmall])
    }
}

struct PRDWidget: Widget {
    let kind = "console.prds"
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: kind, intent: PRDConfig.self, provider: Provider<PRDConfig>()) {
            BoardView(entry: $0, board: .prds)
        }
        .configurationDisplayName("Estado de PRDs")
        .description("Consulta la revisión y el avance de las tareas de un proyecto.")
        .supportedFamilies([.systemMedium, .systemLarge])
    }
}

struct BoardView: View {
    let entry: BoardEntry
    let board: Board
    @Environment(\.widgetFamily) private var family
    private var project: String { (entry.repo as NSString).lastPathComponent }
    private var link: URL? {
        guard let pairing = entry.pairing else { return nil }
        let action: WidgetRoute.Action = board != .shortcut || entry.message != nil ? .project : entry.chat.isEmpty ? .new : .chat
        return WidgetRoute(action, repo: entry.repo, id: entry.chat, pairing: pairing).url
    }

    var body: some View {
        Group {
            if board == .shortcut {
                VStack(alignment: .leading, spacing: 5) {
                    HStack {
                        Text("exe").font(.headline.monospaced()).foregroundStyle(Ink.accent)
                        Spacer()
                        Image(systemName: "arrow.up.right").foregroundStyle(Ink.muted)
                    }
                    Spacer()
                    Image(systemName: entry.chat.isEmpty ? "plus.bubble.fill" : "bubble.left.fill")
                        .font(.title2).foregroundStyle(Ink.accent).widgetAccentable()
                        .frame(width: 42, height: 42).background(Ink.accent.opacity(0.13), in: .rect(cornerRadius: 12))
                    Text(entry.message ?? (entry.chat.isEmpty ? "Nuevo chat" : entry.chatName ?? entry.chat))
                        .font(.headline).lineLimit(2).minimumScaleFactor(0.75)
                    if !project.isEmpty { Text(project).font(.caption.monospaced()).foregroundStyle(Ink.muted).lineLimit(1) }
                }
            } else {
                list
            }
        }
        .foregroundStyle(Ink.text)
        .privacySensitive()
        .widgetURL(link)
        .containerBackground(for: .widget) { Ink.bg }
    }

    private var list: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 6) {
                Image(systemName: board == .chats ? "bubble.left.and.bubble.right.fill" : "doc.text.fill")
                    .foregroundStyle(Ink.accent).widgetAccentable()
                Text(board == .chats ? "Chats activos" : "PRDs").font(.subheadline.bold())
                Text(board == .chats ? String(entry.rows.count) : project)
                    .font(.caption.monospaced()).foregroundStyle(Ink.muted).lineLimit(1)
                Spacer(minLength: 0)
                if entry.pairing != nil {
                    if entry.stale { Image(systemName: "wifi.slash").foregroundStyle(Ink.accent) }
                    Text(entry.date, style: .time).font(.caption2).foregroundStyle(Ink.faint)
                }
                Button(intent: RefreshConsole()) {
                    Image(systemName: "arrow.clockwise").font(.footnote.bold())
                        .frame(width: 28, height: 28).background(Ink.raised, in: Circle())
                }.buttonStyle(.plain).foregroundStyle(Ink.accent)
            }
            if entry.rows.isEmpty {
                Text(entry.message ?? (board == .chats ? "Sin chats activos" : "Sin PRDs en este proyecto"))
                    .foregroundStyle(Ink.muted).font(.subheadline)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if let pairing = entry.pairing {
                ForEach(entry.rows.prefix(family == .systemLarge ? 7 : 3), id: \.target) { row in
                    Link(destination: WidgetRoute(board == .chats ? .chat : .prd, repo: row.repo, id: row.target, pairing: pairing).url) {
                        VStack(spacing: 4) {
                            HStack(spacing: 6) {
                                Text(row.title).font(.footnote.weight(.medium)).lineLimit(1)
                                if board == .chats {
                                    Text((row.repo as NSString).lastPathComponent)
                                        .font(.caption.monospaced()).foregroundStyle(Ink.muted).lineLimit(1).layoutPriority(-1)
                                }
                                Spacer(minLength: 0)
                                StatusBadge(title: row.status.name, tone: row.status.color).layoutPriority(1)
                                if let percent = row.percent {
                                    Text("\(percent)%").font(.caption2.monospacedDigit()).foregroundStyle(Ink.muted)
                                }
                            }
                            if let percent = row.percent {
                                ProgressView(value: Double(percent), total: 100).tint(row.status.color)
                            }
                        }
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .contentShape(Rectangle())
                    }
                }
                if entry.rows.count < (family == .systemLarge ? 7 : 3) { Spacer(minLength: 0) }
            }
        }
        .lineLimit(1).minimumScaleFactor(0.8)
    }
}

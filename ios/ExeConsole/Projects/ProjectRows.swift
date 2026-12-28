import SwiftUI

struct ProjectSummary: View {
    let sessions: [Session]
    let host: String
    var body: some View {
        let live = sessions.filter(\.alive)
        VStack(alignment: .leading, spacing: 17) {
            HStack(spacing: 7) {
                Image(systemName: "desktopcomputer").foregroundStyle(Ink.ok)
                Text(host).lineLimit(1).font(.footnote.monospaced()).foregroundStyle(Ink.muted)
                Spacer()
                Circle().fill(Ink.ok).frame(width: 7, height: 7)
            }
            HStack(spacing: 12) {
                metric("Chats", live.filter { $0.agent == "chat" }.count, Ink.text)
                metric("Terminales", live.filter { $0.agent != "chat" }.count, Ink.text)
                metric("Te esperan", live.filter(\.waiting).count, Ink.accent)
            }
        }.padding(.vertical, 8)
    }
    private func metric(_ label: String, _ value: Int, _ color: Color) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(value.formatted()).font(.title2.monospacedDigit().weight(.semibold))
                .foregroundStyle(value == 0 ? Ink.faint : color)
                .contentTransition(.numericText())
            Text(label).font(.caption).foregroundStyle(Ink.muted)
        }.frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct RepoRow: View {
    let repo: String
    let live: Int
    let waiting: Bool
    var body: some View {
        HStack(spacing: 12) {
            ConsoleIcon(icon: live > 0 ? "folder.fill" : "folder",
                        color: waiting ? Ink.accent : live > 0 ? Ink.active : Ink.faint)
            VStack(alignment: .leading, spacing: 4) {
                Text((repo as NSString).lastPathComponent).font(.body.weight(.medium)).lineLimit(1)
                if waiting { Text("Esperando tu respuesta").font(.caption).foregroundStyle(Ink.accent) }
            }
            Spacer()
            if live > 0 {
                Text(live.formatted()).font(.caption.monospacedDigit().weight(.medium))
                    .padding(.horizontal, 9).padding(.vertical, 4)
                    .background(Ink.border, in: Capsule())
                    .accessibilityLabel(live == 1 ? "1 sesión" : "\(live) sesiones")
            }
        }.padding(.vertical, 3)
    }
}

struct SessionRow: View {
    @Environment(Console.self) private var console
    let session: Session
    var body: some View {
        let chat = session.agent == "chat"
        HStack(spacing: 12) {
            ConsoleIcon(icon: chat ? "bubble.left.and.text.bubble.right" : "terminal",
                        color: !session.alive ? Ink.faint : session.waiting ? Ink.accent : chat ? Ink.active : Ink.ok)
            VStack(alignment: .leading, spacing: 5) {
                Text(session.displayName)
                    .font(session.displayName == session.id ? .subheadline.monospaced().weight(.medium) : .subheadline.weight(.medium))
                    .lineLimit(2)
                if chat {
                    HStack(spacing: 8) {
                        if session.displayName != session.id { Text(session.id).font(.caption.monospaced()) }
                        if let usage = console.metrics[session.id]?.context, usage.max > 0 {
                            ContextGauge(usage: usage, compact: true)
                        }
                    }.foregroundStyle(Ink.muted)
                }
            }
            Spacer()
            if !session.alive { StatusBadge(title: "Terminó", tone: Ink.muted) }
            else if session.waiting { StatusBadge(title: "Te espera", tone: Ink.accent).layoutPriority(1) }
            else if !chat { Text(session.agent).font(.caption.monospaced()).foregroundStyle(Ink.faint) }
        }.padding(.vertical, 3)
    }
}

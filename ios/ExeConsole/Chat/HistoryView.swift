import SwiftUI

// «Chats anteriores»: las conversaciones que Claude Code guardó del repo (GET /api/history).
// Retomar una crea un chat con `resume`; si ya está abierta, el servidor devuelve esa misma.

struct PastChat: Decodable, Identifiable {
    let id: String
    let title: String
    let at: Double // ms desde 1970
    let branch: String?
}

private struct HistoryPage: Decodable { let sessions: [PastChat] }

/// Valor de navegación hacia el historial del repo.
struct ChatHistory: Hashable { let repo: String }

struct HistoryView: View {
    let server: Server
    let repo: String
    let resume: (String) async -> Void

    private static let page = 50
    @State private var list: [PastChat] = []
    @State private var more = false
    @State private var loading = false
    @State private var error: String?
    @State private var filter = ""
    @State private var opening: String?

    private var shown: [PastChat] {
        let q = filter.trimmingCharacters(in: .whitespaces)
        return q.isEmpty ? list : list.filter { $0.title.localizedCaseInsensitiveContains(q) }
    }

    var body: some View {
        List {
            Group {
                if let error { Text(error).foregroundStyle(Ink.alert).font(.footnote) }
                ForEach(shown) { chat in
                    Button {
                        opening = chat.id
                        Task {
                            await resume(chat.id)
                            opening = nil
                        }
                    } label: {
                        HStack {
                            ConsoleIcon(icon: "clock.arrow.circlepath", color: Ink.muted)
                            VStack(alignment: .leading, spacing: 3) {
                                Text(chat.title).lineLimit(2).foregroundStyle(Ink.text)
                                Text(Date(timeIntervalSince1970: chat.at / 1000).formatted(date: .abbreviated, time: .shortened)
                                    + (chat.branch.map { " · \($0)" } ?? ""))
                                    .font(.caption).foregroundStyle(Ink.muted)
                            }
                            Spacer()
                            if opening == chat.id { ProgressView() }
                        }
                    }
                    .buttonStyle(Tactile())
                    .disabled(opening != nil)
                }
                if loading {
                    ProgressView().frame(maxWidth: .infinity)
                } else if more {
                    Button("Cargar más") { Task { await load() } }
                } else if error == nil, shown.isEmpty {
                    Text(list.isEmpty ? "Este repo aún no tiene conversaciones." : "Nada coincide.").foregroundStyle(Ink.muted)
                }
            }
            .listRowBackground(Ink.surface)
            .listRowSeparatorTint(Ink.border)
        }
        .consoleList()
        .searchable(text: $filter, prompt: "Buscar por título")
        .refreshable {
            list = []
            await load()
        }
        .navigationTitle("Chats anteriores")
        .navigationBarTitleDisplayMode(.inline)
        .task { if list.isEmpty { await load() } }
    }

    private func load() async {
        loading = true
        defer { loading = false }
        do {
            let out: HistoryPage = try await server.request(
                "GET", "api/history", query: ["repo": repo, "offset": String(list.count), "limit": String(Self.page)])
            list += out.sessions
            more = out.sessions.count == Self.page
            error = nil
        } catch {
            self.error = "No se pudo leer el historial: \(error.localizedDescription)"
        }
    }
}

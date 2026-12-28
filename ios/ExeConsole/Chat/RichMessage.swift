import SwiftUI

struct RichMessage: View {
    let text: String

    private struct Block {
        let language: String?
        var lines: [String] = []
    }
    private var blocks: [Block] {
        var result: [Block] = []
        var current = Block(language: nil)
        for line in text.components(separatedBy: "\n") {
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            if trimmed.hasPrefix("```") && (current.language == nil || trimmed == "```") {
                if !current.lines.isEmpty { result.append(current) }
                current = Block(language: current.language == nil ? String(trimmed.dropFirst(3)) : nil)
            } else { current.lines.append(line) }
        }
        if !current.lines.isEmpty { result.append(current) }
        return result
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(Array(blocks.enumerated()), id: \.offset) { _, block in
                let content = block.lines.joined(separator: "\n")
                if let language = block.language {
                    CodeSnippet(language: language, code: content)
                } else {
                    let body = content.trimmingCharacters(in: .newlines)
                    if !body.isEmpty {
                        let rich = try? AttributedString(markdown: body, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))
                        Text(rich ?? AttributedString(body)).lineSpacing(3).textSelection(.enabled)
                    }
                }
            }
        }
    }
}

private struct CodeSnippet: View {
    let language: String
    let code: String
    @State private var copied = false
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text(language.isEmpty ? "Código" : language).font(.caption.monospaced()).foregroundStyle(Ink.muted)
                Spacer()
                Button {
                    UIPasteboard.general.string = code
                    copied = true
                } label: {
                    Label(copied ? "Copiado" : "Copiar", systemImage: copied ? "checkmark" : "doc.on.doc")
                        .font(.caption).frame(minHeight: 38)
                }.buttonStyle(Tactile())
                .task(id: copied) {
                    if copied {
                        try? await Task.sleep(for: .seconds(2))
                        if !Task.isCancelled { copied = false }
                    }
                }
            }.padding(.horizontal, 12).background(Ink.raised)
            ScrollView(.horizontal) {
                Text(verbatim: code).font(.footnote.monospaced()).textSelection(.enabled).padding(12)
            }
        }.clipShape(.rect(cornerRadius: 12)).panel(Ink.surface, radius: 12)
    }
}

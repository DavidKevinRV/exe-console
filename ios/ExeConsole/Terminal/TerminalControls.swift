import SwiftUI
import SwiftTerm

@Observable final class TerminalControls {
    enum Modifier { case off, once, locked }
    weak var view: ConsoleTerminal?
    var control = Modifier.off
    var alt = Modifier.off
    let connection = TerminalConnection()
    @ObservationIgnored var receive: ((String, Bool) -> Void)?
    var focused = false
    var pasteRequest: String?
    var atEnd = true
    var dimensions = ""
    var matches = ""
    var fontSize = UserDefaults.standard.object(forKey: "terminalSize") as? Double ?? 13
    private var previousTap: (String, TimeInterval)?

    func resize(_ value: Double) {
        let next = min(24, max(9, value.rounded()))
        guard next != fontSize else { return }
        fontSize = next
        view?.font = .monospacedSystemFont(ofSize: next, weight: .regular)
        UserDefaults.standard.set(next, forKey: "terminalSize")
    }

    private func sync() {
        view?.controlModifier = control != .off
        view?.metaModifier = alt != .off
    }

    func consumed(_ key: String) {
        if key == "Ctrl", control == .once { control = .off }
        if key == "Alt", alt == .once { alt = .off }
        sync()
    }

    func press(_ key: String) {
        guard let view else { return }
        if key == "Ctrl" || key == "Alt" {
            let now = ProcessInfo.processInfo.systemUptime
            let current = key == "Ctrl" ? control : alt
            let double = previousTap?.0 == key && now - (previousTap?.1 ?? 0) < 0.4
            let next: Modifier = current == .off ? .once : double && current == .once ? .locked : .off
            previousTap = (key, now)
            if key == "Ctrl" { control = next; alt = .off }
            else { alt = next; control = .off }
            sync()
            return
        }
        if key == "Pegar" { view.paste(nil); return }
        if control == .off && alt == .off {
            switch key {
            case "↑": view.sendKeyUp(); return
            case "↓": view.sendKeyDown(); return
            case "←": view.sendKeyLeft(); return
            case "→": view.sendKeyRight(); return
            case "Home": view.sendKeyHome(); return
            case "End": view.sendKeyEnd(); return
            default: break
            }
        }
        view.send(txt: TerminalKeys.sequence(key, control: control != .off, alt: alt != .off))
        consumed("Ctrl")
        consumed("Alt")
    }

    func find(_ text: String, forward: Bool) {
        guard let view else { return }
        guard !text.isEmpty else { view.clearSearch(); matches = ""; return }
        let found = forward ? view.findNext(text) : view.findPrevious(text)
        let summary = view.searchMatchSummary(text)
        matches = found ? "\(summary.index)/\(summary.total)" : "0"
    }
}

final class ConsoleTerminal: TerminalView {
    weak var controls: TerminalControls?
    override func paste(_ sender: Any?) {
        guard let text = UIPasteboard.general.string else { return }
        if text.contains(where: \.isNewline) {
            controls?.pasteRequest = text
        } else { pasteText(text) }
    }

    override func becomeFirstResponder() -> Bool {
        let result = super.becomeFirstResponder()
        if result { DispatchQueue.main.async { [weak self] in self?.controls?.focused = true } }
        return result
    }

    override func resignFirstResponder() -> Bool {
        let result = super.resignFirstResponder()
        if result { DispatchQueue.main.async { [weak self] in self?.controls?.focused = false } }
        return result
    }
}

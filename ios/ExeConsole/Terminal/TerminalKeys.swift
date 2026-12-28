import Foundation

enum KeyPanel: String, CaseIterable {
    case main = "Inicio", shortcuts = "Atajos", navigation = "Mover", symbols = "Símbolos", functions = "Fn", commands = "Comandos"

    var icon: String {
        switch self {
        case .main: "keyboard"
        case .shortcuts: "control"
        case .navigation: "arrow.up.and.down.and.arrow.left.and.right"
        case .symbols: "curlybraces"
        case .functions: "function"
        case .commands: "terminal"
        }
    }

    static let defaultCommands = "git status\ngit diff\nclear\n/flow\n/exe\n/compact"

    func rows(_ commands: String) -> [[String]] {
        switch self {
        case .main: return [["/", "-", "|", "~", "↑", "⌫", "Pegar"], ["Esc", "Tab", "Ctrl", "Alt", "←", "↓", "→"]]
        case .shortcuts: return [["^C","^D","^Z","^L","^R"], ["^A","^E","^U","^K","^W"]]
        case .navigation: return [["Home","End","PgUp","PgDn","Ins","Del"], ["⇧Tab","←","↑","↓","→","↵"]]
        case .symbols: return [Array("/\\|~`$&*").map(String.init), Array("{}[]<>;:").map(String.init)]
        case .functions: return [(1...6).map { "F\($0)" }, (7...12).map { "F\($0)" }]
        case .commands:
            let lines = commands.split(whereSeparator: \.isNewline).map(String.init)
            let list = lines.isEmpty ? Self.defaultCommands.components(separatedBy: "\n") : lines
            return [Array(list.prefix(3)), Array(list.dropFirst(3).prefix(3))]
        }
    }
}

enum TerminalKeys {
    static let directions = ["↑":"A", "↓":"B", "→":"C", "←":"D", "Home":"H", "End":"F"]
    static let repeats = ["↑","↓","←","→","⌫","Del","PgUp","PgDn"]
    static func sequence(_ key: String, control: Bool = false, alt: Bool = false) -> String {
        let esc = "\u{1b}"
        let modifier = 1 + (control ? 4 : 0) + (alt ? 2 : 0)
        let parameter = modifier == 1 ? "" : ";\(modifier)"
        if let code = directions[key] { return esc + "[" + (modifier == 1 ? "" : "1" + parameter) + code }
        if let code = ["Ins":2,"Del":3,"PgUp":5,"PgDn":6][key] { return "\(esc)[\(code)\(parameter)~" }
        if key.hasPrefix("F"), let i = Int(key.dropFirst()), (1...12).contains(i) {
            if i <= 4 { return esc + (modifier == 1 ? "O" : "[1" + parameter) + ["P","Q","R","S"][i-1] }
            return "\(esc)[\([15,17,18,19,20,21,23,24][i-5])\(parameter)~"
        }
        if key.hasPrefix("^"), let value = key.last?.asciiValue { return String(UnicodeScalar(value & 31)) }
        let prefix = alt ? esc : ""
        if control, let byte = key.first?.asciiValue, (91...95).contains(byte) { return prefix + String(UnicodeScalar(byte & 31)) }
        return prefix + (["Esc":esc,"Tab":"\t","⇧Tab":esc+"[Z","⌫":"\u{7f}","↵":"\r"][key] ?? key)
    }
}

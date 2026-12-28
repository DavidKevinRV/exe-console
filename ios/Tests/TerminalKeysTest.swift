// swiftc ios/ExeConsole/Terminal/TerminalKeys.swift ios/Tests/TerminalKeysTest.swift -o /tmp/exe-key-test && /tmp/exe-key-test
import Foundation

@main
struct TerminalKeysTest {
    static func main() {
        for (key, byte) in ["^C":3, "^D":4, "^Z":26, "^L":12, "^R":18, "^A":1, "^E":5, "^U":21, "^K":11, "^W":23] {
            precondition(Array(TerminalKeys.sequence(key).utf8) == [UInt8(byte)])
        }
        for (key, suffix) in ["⇧Tab":"[Z", "Home":"[H", "End":"[F", "PgUp":"[5~", "PgDn":"[6~", "Ins":"[2~", "Del":"[3~"] {
            precondition(TerminalKeys.sequence(key) == "\u{1b}" + suffix)
        }
        let codes = ["OP","OQ","OR","OS","[15~","[17~","[18~","[19~","[20~","[21~","[23~","[24~"]
        for (index, code) in codes.enumerated() {
            precondition(TerminalKeys.sequence("F\(index + 1)") == "\u{1b}" + code)
        }
        precondition(TerminalKeys.sequence("←", control: true) == "\u{1b}[1;5D")
        precondition(TerminalKeys.sequence("→", alt: true) == "\u{1b}[1;3C")
        precondition(TerminalKeys.sequence("Tab") == "\t")
        precondition(TerminalKeys.sequence("⌫") == "\u{7f}")
        precondition(TerminalKeys.sequence("↵") == "\r")
        precondition(KeyPanel.commands.rows("abc\r\ndef\nghi").flatMap { $0 } == ["abc","def","ghi"])
        precondition(KeyPanel.commands.rows("").flatMap { $0 }.count == 6)
        print("TerminalKeys OK")
    }
}

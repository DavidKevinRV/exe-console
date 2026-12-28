import SwiftUI

/// Mantener los colores en sRGB alineados con src/app.css.
enum Ink {
    private static func rgb(_ value: Int) -> Color {
        Color(.sRGB, red: Double(value >> 16) / 255,
              green: Double(value >> 8 & 255) / 255, blue: Double(value & 255) / 255)
    }

    static let bg = rgb(0x0d0e10)
    static let surface = rgb(0x15171c)
    static let raised = rgb(0x1b1e22)
    static let border = rgb(0x2c3038)
    static let text = rgb(0xe4e6e9)
    static let muted = rgb(0xa3acba)
    static let faint = rgb(0x89919e)
    static let accent = rgb(0xffc36b)
    static let active = rgb(0x6ea8fe)
    static let review = rgb(0xb79cf5)
    static let ok = rgb(0x6fcf97)
    static let alert = rgb(0xf0776c)
    static let onAccent = rgb(0x1a1408)
}


import SwiftUI

extension View {
    func consoleList() -> some View {
        scrollContentBackground(.hidden)
            .background(Ink.bg.ignoresSafeArea())
            .listSectionSpacing(18)
            .font(.subheadline)
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(Ink.bg, for: .navigationBar)
    }

    func panel(_ fill: Color, border: Color = Ink.border, radius: CGFloat = 10) -> some View {
        background(fill, in: RoundedRectangle(cornerRadius: radius))
            .overlay(RoundedRectangle(cornerRadius: radius).strokeBorder(border))
    }

    func consoleField() -> some View {
        textFieldStyle(.plain).padding(.horizontal, 12).padding(.vertical, 10)
            .frame(minHeight: 44).panel(Ink.bg, radius: 8)
    }
}

struct PrimaryAction: ButtonStyle {
    @AppStorage("feedback") private var feedback = true
    @Environment(\.isEnabled) private var enabled
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.subheadline.weight(.semibold))
            .foregroundStyle(Ink.onAccent)
            .padding(.horizontal, 14).frame(minHeight: 44)
            .background(Ink.accent, in: .rect(cornerRadius: 7))
            .opacity(enabled ? (configuration.isPressed ? 0.8 : 1) : 0.45)
            .scaleEffect(configuration.isPressed && !reduceMotion ? 0.97 : 1)
            .sensoryFeedback(.selection, trigger: configuration.isPressed) { _, down in feedback && down }
            .animation(.easeOut(duration: 0.16), value: configuration.isPressed)
    }
}


import SwiftUI

struct Tactile: ButtonStyle {
    @Environment(\.accessibilityReduceMotion) private var reduced
    @Environment(\.isEnabled) private var enabled
    @AppStorage("feedback") private var feedback = true

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .opacity(!enabled ? 0.4 : configuration.isPressed ? 0.66 : 1)
            .scaleEffect(configuration.isPressed && !reduced ? 0.94 : 1)
            .animation(reduced ? nil : .snappy(duration: 0.18), value: configuration.isPressed)
            .sensoryFeedback(.selection, trigger: configuration.isPressed) { _, down in feedback && down }
    }
}

struct ConsoleIcon: View {
    let icon: String
    let color: Color
    var body: some View {
        Image(systemName: icon)
            .font(.system(size: 15, weight: .medium))
            .foregroundStyle(color)
            .frame(width: 34, height: 34)
            .background(color.opacity(0.11), in: .rect(cornerRadius: 10))
            .accessibilityHidden(true)
    }
}

struct ConsoleTabs: View {
    let choices: [String]
    @Binding var selection: String
    @Namespace private var indicator
    @Environment(\.accessibilityReduceMotion) private var reduced

    var body: some View {
        HStack(spacing: 3) {
            ForEach(choices, id: \.self) { choice in
                Button {
                    withAnimation(reduced ? nil : .snappy(duration: 0.25)) { selection = choice }
                } label: {
                    Text(choice).font(.subheadline.weight(.medium))
                        .foregroundStyle(selection == choice ? Ink.text : Ink.muted)
                        .frame(maxWidth: .infinity, minHeight: 40)
                        .background {
                            if choice == selection {
                                RoundedRectangle(cornerRadius: 9).fill(Ink.border)
                                    .matchedGeometryEffect(id: "choice", in: indicator)
                            }
                        }
                        .contentShape(Rectangle())
                }
                .buttonStyle(Tactile())
                .accessibilityAddTraits(selection == choice ? .isSelected : [])
            }
        }.padding(3).background(Ink.bg, in: .rect(cornerRadius: 11))
    }
}

extension View {
    @ViewBuilder func sessionTransition(id: String, namespace: Namespace.ID, enabled: Bool) -> some View {
        if enabled { navigationTransition(.zoom(sourceID: id, in: namespace)) }
        else { self }
    }
}

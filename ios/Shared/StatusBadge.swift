import SwiftUI

struct StatusBadge: View {
    let title: String
    let tone: Color

    var body: some View {
        HStack(spacing: 6) {
            Circle().fill(tone).frame(width: 6, height: 6)
            Text(title).font(.caption.weight(.medium))
        }
        .foregroundStyle(tone)
        .padding(.horizontal, 8).padding(.vertical, 3)
        .background(tone.opacity(0.14), in: Capsule())
        .fixedSize(horizontal: false, vertical: true)
    }
}

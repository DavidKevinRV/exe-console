import Foundation

func chatTitle(_ title: String?, fallback: String) -> String {
    guard let title = title?.trimmingCharacters(in: .whitespacesAndNewlines), !title.isEmpty else { return fallback }
    return title
}

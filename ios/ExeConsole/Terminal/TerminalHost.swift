import SwiftTerm
import SwiftUI
import UIKit

struct TerminalHost: UIViewRepresentable {
    let server: Server
    let id: String
    let controls: TerminalControls

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> TerminalView {
        let view = ConsoleTerminal(frame: .zero)
        view.inputAccessoryView = nil
        view.setCursorStyle(.steadyBlock)
        view.controls = controls
        controls.view = view
        view.highlightsAllSearchMatches = true
        view.searchMatchBackgroundColor = UIColor(Ink.accent)
        view.selectionHandleColor = UIColor(Ink.accent)
        NotificationCenter.default.addObserver(context.coordinator, selector: #selector(Coordinator.ctrl), name: .terminalViewControlModifierReset, object: view)
        NotificationCenter.default.addObserver(context.coordinator, selector: #selector(Coordinator.alt), name: .terminalViewMetaModifierReset, object: view)
        context.coordinator.controls = controls
        view.addGestureRecognizer(UIPinchGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.zoom)))
        view.nativeBackgroundColor = UIColor(Ink.bg)
        view.nativeForegroundColor = UIColor(Ink.text)
        view.caretColor = UIColor(Ink.accent)
        view.font = .monospacedSystemFont(ofSize: controls.fontSize, weight: .regular)
        view.terminalDelegate = context.coordinator
        context.coordinator.connect(server.socket("pty/\(id)"), to: view)
        DispatchQueue.main.async { _ = view.becomeFirstResponder() }
        return view
    }

    func updateUIView(_ view: TerminalView, context: Context) {}

    static func dismantleUIView(_ view: TerminalView, coordinator: Coordinator) {
        NotificationCenter.default.removeObserver(coordinator)
        coordinator.resizeTask?.cancel()
        coordinator.controls = nil
        coordinator.task?.cancel(with: .goingAway, reason: nil)
    }

    final class Coordinator: NSObject, TerminalViewDelegate {
        weak var controls: TerminalControls?
        @objc func ctrl() { controls?.consumed("Ctrl") }
        @objc func alt() { controls?.consumed("Alt") }
        private var initialSize = 13.0
        @objc func zoom(_ gesture: UIPinchGestureRecognizer) {
            guard let controls else { return }
            if gesture.state == .began { initialSize = controls.fontSize }
            controls.resize(initialSize * gesture.scale)
        }
        var task: URLSessionWebSocketTask?
        var resizeTask: Task<Void, Never>?
        private var redraw = true // el primer tamaño fuerza al TUI a repintarse entero, como en la web

        func connect(_ task: URLSessionWebSocketTask, to view: TerminalView) {
            self.task = task
            task.resume()
            Task { [weak view] in
                do {
                    while true {
                        let message = try await task.receive()
                        guard let view, controls?.view === view else { return }
                        controls?.connected = true
                        if case .string(let text) = message { view.feed(text: text) }
                    }
                } catch {
                    guard let view, controls?.view === view else { return }
                    controls?.connected = false
                    controls?.failure = error.localizedDescription
                }
            }
        }

        private func post(_ msg: [String: Any]) {
            guard let task, let data = try? JSONSerialization.data(withJSONObject: msg) else { return }
            task.send(.string(String(decoding: data, as: UTF8.self))) { _ in }
        }

        func send(source: TerminalView, data: ArraySlice<UInt8>) {
            post(["t": "i", "d": String(decoding: data, as: UTF8.self)])
        }

        func sizeChanged(source: TerminalView, newCols: Int, newRows: Int) {
            guard newCols > 1, newRows > 1 else { return }
            // Al animar el teclado, enviar al PTY solo la geometría final.
            resizeTask?.cancel()
            resizeTask = Task { [weak self] in
                try? await Task.sleep(for: .milliseconds(75))
                guard !Task.isCancelled, let self else { return }
                self.post(["t": "r", "cols": newCols, "rows": newRows, "redraw": self.redraw])
                self.redraw = false
                self.controls?.dimensions = "\(newCols) × \(newRows)"
            }
        }

        func setTerminalTitle(source: TerminalView, title: String) {}
        func hostCurrentDirectoryUpdate(source: TerminalView, directory: String?) {}
        func scrolled(source: TerminalView, position: Double) {
            DispatchQueue.main.async { [weak self] in self?.controls?.atEnd = position >= 0.999 }
        }
        func requestOpenLink(source: TerminalView, link: String, params: [String: String]) {
            if let url = URL(string: link) { UIApplication.shared.open(url) }
        }
        func clipboardCopy(source: TerminalView, content: Data) {
            UIPasteboard.general.string = String(decoding: content, as: UTF8.self)
        }
        func rangeChanged(source: TerminalView, startY: Int, endY: Int) {}
    }
}

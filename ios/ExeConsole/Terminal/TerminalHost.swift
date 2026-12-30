import SwiftTerm
import SwiftUI
import UIKit

struct TerminalHost: UIViewRepresentable {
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
        configureReceiver(view, context: context)
        DispatchQueue.main.async { _ = view.becomeFirstResponder() }
        return view
    }

    func updateUIView(_ view: TerminalView, context: Context) {}

    private func configureReceiver(_ view: TerminalView, context: Context) {
        let coordinator = context.coordinator
        controls.receive = { [weak view, weak coordinator] text, first in
            guard let view, let coordinator else { return }
            if first {
                // attachPty repite el historial completo, incluso cuando está vacío.
                view.clearSearch()
                view.resetToInitialState()
                coordinator.redraw = true
                let size = view.terminalDimensions
                coordinator.sizeChanged(source: view, newCols: size.cols, newRows: size.rows)
            }
            view.feed(text: text)
        }
    }

    static func dismantleUIView(_ view: TerminalView, coordinator: Coordinator) {
        NotificationCenter.default.removeObserver(coordinator)
        coordinator.resizeTask?.cancel()
        coordinator.controls = nil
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
        var resizeTask: Task<Void, Never>?
        var redraw = true

        func send(source: TerminalView, data: ArraySlice<UInt8>) {
            controls?.connection.post(["t": "i", "d": String(decoding: data, as: UTF8.self)])
        }

        func sizeChanged(source: TerminalView, newCols: Int, newRows: Int) {
            guard newCols > 1, newRows > 1 else { return }
            // Al animar el teclado, enviar al PTY solo la geometría final.
            resizeTask?.cancel()
            resizeTask = Task { [weak self] in
                try? await Task.sleep(for: .milliseconds(75))
                guard !Task.isCancelled, let self else { return }
                guard let connection = self.controls?.connection, connection.connected else { return }
                connection.post(["t": "r", "cols": newCols, "rows": newRows, "redraw": self.redraw])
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

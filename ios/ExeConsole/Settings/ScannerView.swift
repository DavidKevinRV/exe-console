import SwiftUI
import VisionKit

/// Lee el QR de «Emparejar dispositivo móvil» de la Mac y devuelve su texto.
struct ScannerSheet: View {
    let onCode: (String) -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Group {
                if DataScannerViewController.isSupported && DataScannerViewController.isAvailable {
                    Scanner { code in
                        onCode(code)
                        dismiss()
                    }
                    .ignoresSafeArea()
                    .overlay {
                        RoundedRectangle(cornerRadius: 28).stroke(Ink.accent, lineWidth: 2)
                            .aspectRatio(1, contentMode: .fit).frame(maxWidth: 300)
                            .padding(32).allowsHitTesting(false)
                    }
                } else {
                    ContentUnavailableView("Cámara no disponible", systemImage: "camera.badge.ellipsis",
                                           description: Text("Permite el acceso a la cámara en Configuración → exe."))
                }
            }
            .navigationTitle("Escanea el QR de la Mac")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancelar") { dismiss() } } }
        }
    }
}

private struct Scanner: UIViewControllerRepresentable {
    let onCode: (String) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(onCode: onCode) }

    func makeUIViewController(context: Context) -> DataScannerViewController {
        let scanner = DataScannerViewController(recognizedDataTypes: [.barcode(symbologies: [.qr])],
                                                qualityLevel: .balanced, isHighlightingEnabled: true)
        scanner.delegate = context.coordinator
        return scanner
    }

    func updateUIViewController(_ scanner: DataScannerViewController, context: Context) {
        if !scanner.isScanning { try? scanner.startScanning() }
    }

    final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        let onCode: (String) -> Void
        private var done = false
        init(onCode: @escaping (String) -> Void) { self.onCode = onCode }

        func dataScanner(_ scanner: DataScannerViewController, didAdd items: [RecognizedItem], allItems: [RecognizedItem]) {
            for case .barcode(let code) in items {
                guard !done, let text = code.payloadStringValue, text.hasPrefix("execonsole://") else { continue }
                done = true
                scanner.stopScanning()
                onCode(text)
            }
        }
    }
}

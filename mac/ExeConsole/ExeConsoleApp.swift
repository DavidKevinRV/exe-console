import AppKit
import SwiftUI
import WebKit

// La misma consola de siempre (http://127.0.0.1:5199) en una ventana propia.
// El servidor no vive aquí: lo mantiene encendido el LaunchAgent (mac/server.plist),
// así cerrar la app no mata las sesiones ni deja sin servidor al iPhone.

let consoleURL = URL(string: "http://127.0.0.1:5199/")!

/// Idioma elegido en Preferencias → Apariencia (la página lo manda por el handler "ui").
func tr(_ es: String, _ en: String) -> String {
    UserDefaults.standard.string(forKey: "lang") == "en" ? en : es
}

@main
struct ExeConsoleApp: App {
    @State private var browser = Browser()
    @AppStorage("lang") private var lang = "es" // redibuja los menús al cambiar de idioma

    var body: some Scene {
        Window(tr("exe · consola del flow", "exe · flow console"), id: "main") {
            WebView(webView: browser.webView)
                .frame(minWidth: 900, minHeight: 600)
                .ignoresSafeArea()
        }
        .commands {
            CommandGroup(after: .appInfo) { PairCommand() }
            CommandGroup(replacing: .appSettings) {
                // la ventana de preferencias vive en la página (Dispositivos + Settings)
                Button(tr("Ajustes…", "Settings…")) { browser.webView.evaluateJavaScript("window.openPreferences?.()") }
                    .keyboardShortcut(",")
            }
            CommandGroup(after: .toolbar) {
                Button(tr("Recargar", "Reload")) { browser.webView.load(URLRequest(url: consoleURL)) }
                    .keyboardShortcut("r")
            }
        }

        Window(tr("Emparejar dispositivo móvil", "Pair mobile device"), id: "pair") { PairingView() }
            .windowResizability(.contentSize)
    }
}

private struct PairCommand: View {
    @Environment(\.openWindow) private var openWindow
    var body: some View {
        Button(tr("Emparejar dispositivo móvil…", "Pair mobile device…")) { openWindow(id: "pair") }
    }
}

private struct WebView: NSViewRepresentable {
    let webView: WKWebView
    func makeNSView(context: Context) -> WKWebView { webView }
    func updateNSView(_ view: WKWebView, context: Context) {}
}

@Observable
final class Browser: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    let webView: WKWebView

    override init() {
        let configuration = WKWebViewConfiguration()
        webView = WKWebView(frame: .zero, configuration: configuration)
        super.init()
        configuration.userContentController.add(self, name: "ui")
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.isInspectable = true
        webView.load(URLRequest(url: consoleURL))
    }

    /// La página avisa el idioma de la interfaz: menús y ventanas nativas lo siguen.
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let lang = body["lang"] as? String, ["es", "en"].contains(lang) else { return }
        UserDefaults.standard.set(lang, forKey: "lang")
    }

    /// La consola se queda en la ventana; cualquier otra URL (GitHub) va al navegador.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = action.request.url, url.scheme == "http" || url.scheme == "https" else { return .allow }
        if url.host == consoleURL.host, url.port == consoleURL.port { return .allow }
        NSWorkspace.shared.open(url)
        return .cancel
    }

    /// target="_blank" pide una ventana nueva: se abre en el navegador.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url { NSWorkspace.shared.open(url) }
        return nil
    }

    /// Servidor aún arrancando o reiniciándose: se avisa y se reintenta solo.
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        webView.loadHTMLString("""
            <body style="background:#0f1115;color:#9aa0a6;font:14px -apple-system;display:grid;place-items:center;height:90vh">
            <p>\(tr("Esperando al servidor en", "Waiting for the server at")) 127.0.0.1:5199… (\(error.localizedDescription))</p></body>
            """, baseURL: nil)
        Task {
            try? await Task.sleep(for: .seconds(2))
            webView.load(URLRequest(url: consoleURL))
        }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.load(URLRequest(url: consoleURL))
    }
}

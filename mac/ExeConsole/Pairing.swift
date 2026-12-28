import AppKit
import CoreImage.CIFilterBuiltins
import SwiftUI

// Emparejar el iPhone: activa `tailscale serve` hacia la consola, comprueba que el acceso remoto
// responde de verdad y muestra un QR con execonsole://pair?server=https://<mac>.ts.net.
// El QR no es una credencial: solo dice dónde está la Mac. Entra quien tenga tu login de Tailscale.

nonisolated private let tailscale = URL(fileURLWithPath: "/usr/local/bin/tailscale")

@Observable
final class Pairing {
    enum Phase: Equatable {
        case checking
        case problem(String)
        case approve(URL) // Serve aún no está permitido en tu tailnet
        case ready(server: String)
    }

    var phase: Phase = .checking
    private var serve: Process?

    func start() async {
        phase = .checking
        guard FileManager.default.isExecutableFile(atPath: tailscale.path) else {
            return phase = .problem(tr("No encontré el CLI de Tailscale en /usr/local/bin. Instálalo desde Tailscale → Settings → CLI integration.", "Couldn't find the Tailscale CLI in /usr/local/bin. Install it from Tailscale → Settings → CLI integration."))
        }
        guard let status = try? JSONSerialization.jsonObject(with: await run(["status", "--json"]).output) as? [String: Any],
              status["BackendState"] as? String == "Running",
              let me = status["Self"] as? [String: Any],
              let dns = (me["DNSName"] as? String)?.trimmingCharacters(in: CharacterSet(charactersIn: ".")), !dns.isEmpty
        else {
            return phase = .problem(tr("Tailscale no está conectado. Ábrelo e inicia sesión.", "Tailscale is not connected. Open it and sign in."))
        }
        let server = "https://\(dns)"
        if await reachable(server) { return phase = .ready(server: server) }
        await activate(server)
    }

    /// `tailscale serve --bg 5199` se queda esperando si Serve no está permitido en la tailnet:
    /// se muestra el enlace que imprime y se sigue esperando a que lo apruebes.
    private func activate(_ server: String) async {
        serve?.terminate()
        let process = Process()
        process.executableURL = tailscale
        process.arguments = ["serve", "--bg", "5199"]
        let pipe = Pipe()
        process.standardOutput = pipe
        process.standardError = pipe
        serve = process
        do { try process.run() } catch { return phase = .problem(error.localizedDescription) }

        var said = ""
        do {
            for try await line in pipe.fileHandleForReading.bytes.lines {
                said += line + "\n"
                if let range = line.range(of: #"https://login\.tailscale\.com/\S+"#, options: .regularExpression),
                   let url = URL(string: String(line[range])) {
                    phase = .approve(url)
                }
            }
        } catch {}
        process.waitUntilExit()
        guard serve === process else { return } // se canceló o se reinició
        serve = nil
        if process.terminationStatus != 0 {
            return phase = .problem(tr("tailscale serve falló:", "tailscale serve failed:") + "\n\(said.trimmingCharacters(in: .whitespacesAndNewlines))")
        }
        phase = .checking
        // la primera petición HTTPS hace que Tailscale emita el certificado: puede tardar decenas de segundos
        var ok = false
        for _ in 0..<6 where !ok {
            ok = await reachable(server, timeout: 15)
            if !ok { try? await Task.sleep(for: .seconds(2)) }
        }
        phase = ok ? .ready(server: server)
            : .problem(tr("Serve quedó activo pero la consola no responde por \(server). Revisa que el servidor esté corriendo y que `remote` en config.json tenga este host y tu login de Tailscale.", "Serve is on but the console does not answer at \(server). Check that the server is running and that `remote` in config.json has this host and your Tailscale login."))
    }

    func cancel() {
        serve?.terminate()
        serve = nil
    }

    func deactivate() async {
        cancel()
        _ = await run(["serve", "--https=443", "off"])
        phase = .problem(tr("Acceso remoto desactivado. Vuelve a emparejar para activarlo.", "Remote access turned off. Pair again to turn it on."))
    }

    /// Prueba completa: Mac -> Tailscale Serve -> consola, con tu identidad. 200 = el iPhone también entrará.
    private func reachable(_ server: String, timeout: TimeInterval = 8) async -> Bool {
        guard let url = URL(string: "\(server)/api/state") else { return false }
        var request = URLRequest(url: url)
        request.timeoutInterval = timeout
        let response = try? await URLSession.shared.data(for: request).1
        return (response as? HTTPURLResponse)?.statusCode == 200
    }

    private func run(_ args: [String]) async -> (status: Int32, output: Data) {
        await Task.detached {
            let process = Process()
            process.executableURL = tailscale
            process.arguments = args
            let pipe = Pipe()
            process.standardOutput = pipe
            process.standardError = Pipe()
            guard (try? process.run()) != nil else { return (-1, Data()) }
            let data = pipe.fileHandleForReading.readDataToEndOfFile()
            process.waitUntilExit()
            return (process.terminationStatus, data)
        }.value
    }
}

struct PairingView: View {
    @AppStorage("lang") private var lang = "es" // redibuja al cambiar de idioma
    @State private var pairing = Pairing()

    var body: some View {
        VStack(spacing: 16) {
            switch pairing.phase {
            case .checking:
                ProgressView(tr("Activando el acceso remoto…", "Turning on remote access…"))
                Text(tr("La primera vez puede tardar hasta un minuto.", "The first time can take up to a minute.")).font(.caption).foregroundStyle(.secondary)
            case .problem(let message):
                Image(systemName: "exclamationmark.triangle").font(.largeTitle).foregroundStyle(.orange)
                Text(message).multilineTextAlignment(.center).textSelection(.enabled)
                Button(tr("Reintentar", "Retry")) { Task { await pairing.start() } }
            case .approve(let url):
                Image(systemName: "checkmark.shield").font(.largeTitle)
                Text(tr("Tailscale necesita que permitas Serve en tu tailnet (una sola vez).", "Tailscale needs you to allow Serve in your tailnet (once).")).multilineTextAlignment(.center)
                Button(tr("Abrir Tailscale para permitirlo", "Open Tailscale to allow it")) { NSWorkspace.shared.open(url) }
                    .buttonStyle(.borderedProminent)
                ProgressView().controlSize(.small)
                Text(tr("Esperando la aprobación…", "Waiting for approval…")).font(.caption).foregroundStyle(.secondary)
            case .ready(let server):
                Text(tr("Escanea con la cámara del iPhone", "Scan with the iPhone camera")).font(.headline)
                if let qr = qrCode(pairURL(server)) {
                    Image(nsImage: qr).interpolation(.none).resizable().frame(width: 240, height: 240)
                        .padding(12).background(.white, in: .rect(cornerRadius: 12))
                }
                Text(server).font(.caption.monospaced()).textSelection(.enabled)
                Text(tr("Esta Mac ya es el servidor. El iPhone necesita Tailscale activo con tu misma cuenta y la app exe instalada.", "This Mac is already the server. The iPhone needs Tailscale on with your same account and the exe app installed."))
                    .font(.caption).foregroundStyle(.secondary).multilineTextAlignment(.center)
                Button(tr("Desactivar acceso remoto", "Turn off remote access"), role: .destructive) { Task { await pairing.deactivate() } }
                    .buttonStyle(.link)
            }
        }
        .padding(28)
        .frame(width: 380)
        .frame(minHeight: 420)
        .task { await pairing.start() }
        .onDisappear { pairing.cancel() }
    }

    private func pairURL(_ server: String) -> String {
        var parts = URLComponents(string: "execonsole://pair")!
        parts.queryItems = [URLQueryItem(name: "server", value: server)]
        return parts.string!
    }

    private func qrCode(_ text: String) -> NSImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(text.utf8)
        filter.correctionLevel = "M"
        guard let output = filter.outputImage?.transformed(by: CGAffineTransform(scaleX: 10, y: 10)),
              let cg = CIContext().createCGImage(output, from: output.extent) else { return nil }
        return NSImage(cgImage: cg, size: NSSize(width: output.extent.width, height: output.extent.height))
    }
}

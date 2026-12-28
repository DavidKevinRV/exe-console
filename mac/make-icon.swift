// Genera el icono de la app (1024 px) con el mismo logo de la pantalla de bienvenida
// (.mark en src/App.svelte: cuadro 58px radio 16, fondo #29231a, borde #71552f, ">_" #ffc36b de 32px).
// Uso: swift mac/make-icon.swift salida.png
import AppKit

func color(_ hex: UInt32, _ alpha: CGFloat = 1) -> CGColor {
    CGColor(srgbRed: CGFloat(hex >> 16 & 0xff) / 255, green: CGFloat(hex >> 8 & 0xff) / 255, blue: CGFloat(hex & 0xff) / 255, alpha: alpha)
}

let size = 1024
let ctx = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0,
                    space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!

// retícula de macOS: 824 px de contenido centrado
let box = CGRect(x: 100, y: 100, width: 824, height: 824)
let k = box.width / 58 // px de icono por px CSS
let shape = CGPath(roundedRect: box, cornerWidth: 16 * k, cornerHeight: 16 * k, transform: nil)

// resplandor (box-shadow 0 0 48px #ffb54518), recortado para no salirse del lienzo
ctx.saveGState()
ctx.setShadow(offset: .zero, blur: 60, color: color(0xffb545, 0.25))
ctx.addPath(shape)
ctx.setFillColor(color(0x29231a))
ctx.fillPath()
ctx.restoreGState()

// borde de 1px CSS
let inset = box.insetBy(dx: k / 2, dy: k / 2)
ctx.addPath(CGPath(roundedRect: inset, cornerWidth: 16 * k - k / 2, cornerHeight: 16 * k - k / 2, transform: nil))
ctx.setStrokeColor(color(0x71552f))
ctx.setLineWidth(k)
ctx.strokePath()

// ">_" : path 'm4 5 7 7-7 7 M13 19h7' en viewBox 24, dibujado a 32px CSS y centrado
let glyph = 32 * k
let s = glyph / 24
let origin = CGPoint(x: box.midX - glyph / 2, y: box.midY - glyph / 2)
func p(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: origin.x + x * s, y: origin.y + (24 - y) * s) } // y hacia arriba en CG
ctx.move(to: p(4, 5)); ctx.addLine(to: p(11, 12)); ctx.addLine(to: p(4, 19))
ctx.move(to: p(13, 19)); ctx.addLine(to: p(20, 19))
ctx.setStrokeColor(color(0xffc36b))
ctx.setLineWidth(1.8 * s)
ctx.setLineCap(.round)
ctx.setLineJoin(.round)
ctx.strokePath()

let rep = NSBitmapImageRep(cgImage: ctx.makeImage()!)
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))

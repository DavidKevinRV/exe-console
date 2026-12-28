// Recorta el cuadro de contenido (100..924) del icono de Mac y lo aplana sobre #29231a a 1024 px, sin el borde.
import AppKit

let src = NSImage(contentsOfFile: CommandLine.arguments[1])!.cgImage(forProposedRect: nil, context: nil, hints: nil)!
let crop = src.cropping(to: CGRect(x: 100, y: 100, width: 824, height: 824))!
let ctx = CGContext(data: nil, width: 1024, height: 1024, bitsPerComponent: 8, bytesPerRow: 0,
                    space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
ctx.setFillColor(CGColor(srgbRed: 0x29 / 255, green: 0x23 / 255, blue: 0x1a / 255, alpha: 1))
ctx.fill(CGRect(x: 0, y: 0, width: 1024, height: 1024))
ctx.interpolationQuality = .high
ctx.clip(to: CGRect(x: 150, y: 150, width: 724, height: 724)) // solo el ">_": iOS pone sus propias esquinas
ctx.draw(crop, in: CGRect(x: 0, y: 0, width: 1024, height: 1024))
let rep = NSBitmapImageRep(cgImage: ctx.makeImage()!)
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: CommandLine.arguments[2]))

// Draws assets/icon.icns:  swift scripts/icon.swift <iconset folder>
import AppKit
let folder = CommandLine.arguments[1]
func draw(_ px: Int) -> Data {
  let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8, samplesPerPixel: 4,
    hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
  NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
  let t = NSAffineTransform(); t.scale(by: CGFloat(px) / 1024); t.concat()
  let tile = NSBezierPath(roundedRect: NSRect(x: 100, y: 100, width: 824, height: 824), xRadius: 185, yRadius: 185)
  NSGradient(starting: NSColor(red: 0.20, green: 0.33, blue: 0.62, alpha: 1), ending: NSColor(red: 0.11, green: 0.17, blue: 0.36, alpha: 1))!.draw(in: tile, angle: -90)
  NSColor(white: 1, alpha: 0.55).setFill()
  for i in 0..<5 { NSRect(x: 190, y: 355 + i * 76, width: 644, height: 10).fill() }
  // Note heads, stems and beam form one shape, centered on the tile.
  let note = NSBezierPath()
  for (x, y) in [(0.0, 0.0), (260.0, 76.0)] {
    let head = NSBezierPath(ovalIn: NSRect(x: -72, y: -52, width: 144, height: 104))
    let m = NSAffineTransform(); m.translateX(by: x, yBy: y); m.rotate(byDegrees: 22); head.transform(using: m as AffineTransform)
    note.append(head)
    // Stems stop inside the beam, so their square ends never show above its slope.
    note.append(NSBezierPath(rect: NSRect(x: x + 46, y: y + 10, width: 22, height: 250)))
  }
  let beam = NSBezierPath(); beam.move(to: NSPoint(x: 46, y: 222)); beam.line(to: NSPoint(x: 328, y: 304))
  beam.line(to: NSPoint(x: 328, y: 370)); beam.line(to: NSPoint(x: 46, y: 288)); beam.close()
  note.append(beam)
  // The beam and stems weigh it to the right, so it sits left of its outline's center.
  let box = note.bounds, center = NSAffineTransform()
  center.translateX(by: 512 - box.midX - 31, yBy: 512 - box.midY); note.transform(using: center as AffineTransform)
  NSColor.white.setFill()
  note.fill()
  return rep.representation(using: .png, properties: [:])!
}
for s in [16, 32, 128, 256, 512] {
  try! draw(s).write(to: URL(fileURLWithPath: "\(folder)/icon_\(s)x\(s).png"))
  try! draw(s * 2).write(to: URL(fileURLWithPath: "\(folder)/icon_\(s)x\(s)@2x.png"))
}

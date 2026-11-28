import AppKit
import Foundation

func renderTrayIcon(size: Int, outputPath: String) {
  let s = CGFloat(size)
  let rep = NSBitmapImageRep(
    bitmapDataPlanes: nil,
    pixelsWide: size,
    pixelsHigh: size,
    bitsPerSample: 8,
    samplesPerPixel: 4,
    hasAlpha: true,
    isPlanar: false,
    colorSpaceName: .deviceRGB,
    bytesPerRow: 0,
    bitsPerPixel: 0
  )!
  rep.size = NSSize(width: s, height: s)

  NSGraphicsContext.saveGraphicsState()
  NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)

  let ctx = NSGraphicsContext.current!.cgContext
  ctx.clear(CGRect(x: 0, y: 0, width: s, height: s))
  ctx.setShouldAntialias(true)
  ctx.setAllowsAntialiasing(true)

  // Monochrome black-on-transparent macOS Template Image (Electron setTemplateImage(true) handles Dark/Light mode)
  ctx.setFillColor(NSColor.black.cgColor)
  ctx.setStrokeColor(NSColor.black.cgColor)

  let scale = s / 18.0

  // Outer sleek rounded-chevron wing silhouette + inner 5-bar waveform motif
  let outerRing = CGMutablePath()
  outerRing.addRoundedRect(
    in: CGRect(x: 1.4 * scale, y: 2.2 * scale, width: 15.2 * scale, height: 13.6 * scale),
    cornerWidth: 4.0 * scale,
    cornerHeight: 4.0 * scale
  )
  ctx.setLineWidth(1.55 * scale)
  ctx.addPath(outerRing)
  ctx.strokePath()

  // 5 centered crisp audio waveform bars representing Eagle media + audio engine
  let heights: [CGFloat] = [4.2, 7.6, 9.6, 6.4, 3.8]
  let barW = 1.35 * scale
  let gap = 0.85 * scale
  let totalW = CGFloat(heights.count) * barW + CGFloat(heights.count - 1) * gap
  let startX = (s - totalW) / 2.0

  for (idx, h) in heights.enumerated() {
    let bh = h * scale
    let bx = startX + CGFloat(idx) * (barW + gap)
    let by = (s - bh) / 2.0
    let barPath = CGPath(
      roundedRect: CGRect(x: bx, y: by, width: barW, height: bh),
      cornerWidth: barW / 2.0,
      cornerHeight: barW / 2.0,
      transform: nil
    )
    ctx.addPath(barPath)
    ctx.fillPath()
  }

  NSGraphicsContext.restoreGraphicsState()

  let pngData = rep.representation(using: .png, properties: [:])!
  try! pngData.write(to: URL(fileURLWithPath: outputPath))
}

let cwd = FileManager.default.currentDirectoryPath
let buildDir = (cwd as NSString).appendingPathComponent("build")
try? FileManager.default.createDirectory(atPath: buildDir, withIntermediateDirectories: true)

renderTrayIcon(size: 18, outputPath: (buildDir as NSString).appendingPathComponent("trayTemplate.png"))
renderTrayIcon(size: 36, outputPath: (buildDir as NSString).appendingPathComponent("trayTemplate@2x.png"))
print("✅ Generated build/trayTemplate.png and build/trayTemplate@2x.png")

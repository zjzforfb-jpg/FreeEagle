import AppKit
import Foundation

let srcPath = CommandLine.arguments[1]
let outPngPath = CommandLine.arguments[2]

guard let srcImg = NSImage(contentsOfFile: srcPath),
      let tiffData = srcImg.tiffRepresentation,
      let rep = NSBitmapImageRep(data: tiffData) else {
    fputs("Failed to load source image\n", stderr)
    exit(1)
}

let w = rep.pixelsWide
let h = rep.pixelsHigh

// Detect outer border of the warm off-white rounded square along center crosshairs.
// Checkerboard pixels have |R - G| <= 2 and |G - B| <= 2 and specific grey/white values,
// whereas the 3D icon rim has a warm tint or drop-shadow transition before the bright rim.
func isCheckerPixel(x: Int, y: Int) -> Bool {
    guard let c = rep.colorAt(x: x, y: y)?.usingColorSpace(.sRGB) else { return true }
    let r = Int(round(c.redComponent * 255))
    let g = Int(round(c.greenComponent * 255))
    let b = Int(round(c.blueComponent * 255))
    // Checkerboard is pure neutral grey (~191..208) or pure white (~250..255)
    let isNeutral = abs(r - g) <= 2 && abs(g - b) <= 2
    return isNeutral && (r >= 185)
}

// Scan inward from edges along y = h/2 and x = w/2 to find where the warm 3D icon rim starts
// Because the drop shadow sits just outside the rim, let's also find the bright rim peak!
let midY = h / 2
let midX = w / 2

func lum(_ x: Int, _ y: Int) -> Double {
    guard let c = rep.colorAt(x: x, y: y)?.usingColorSpace(.sRGB) else { return 1.0 }
    return 0.299 * c.redComponent + 0.587 * c.greenComponent + 0.114 * c.blueComponent
}

func warmth(_ x: Int, _ y: Int) -> Double {
    guard let c = rep.colorAt(x: x, y: y)?.usingColorSpace(.sRGB) else { return 0.0 }
    return (c.redComponent - c.blueComponent) * 255.0
}

// Find outer rim by scanning inward for the bright rim, and for bottom, look for the dark edge transition below the bright rim!
var leftEdge = 148
for x in 80..<(w / 2) {
    if warmth(x, midY) > 4.0 && lum(x, midY) > 0.80 {
        leftEdge = x
        break
    }
}
var rightEdge = w - 148
for x in stride(from: w - 80, through: w / 2, by: -1) {
    if warmth(x, midY) > 4.0 && lum(x, midY) > 0.80 {
        rightEdge = x
        break
    }
}
var topEdge = 138
for y in 80..<(h / 2) {
    if warmth(midX, y) > 4.0 && lum(midX, y) > 0.80 {
        topEdge = y
        break
    }
}
// For bottom, scan downward from midY + 250 until luminance drops below 0.76 (just past the bottom bevel before the drop shadow)
var bottomEdge = topEdge + (rightEdge - leftEdge)
for y in (h - 200)..<(h - 80) {
    if lum(midX, y) < 0.76 {
        bottomEdge = y
        break
    }
}

// Keep square aspect matching left/right width if very close
let detectedW = rightEdge - leftEdge
if abs((bottomEdge - topEdge) - detectedW) > 12 {
    bottomEdge = topEdge + detectedW
}

// Inset by 10px to cleanly trim any dark bevel / anti-aliased edge / checkerboard pixel
let inset = 10
let cropX = leftEdge + inset
let cropYTop = topEdge + inset
let cropW = (rightEdge - inset) - cropX
let cropH = (bottomEdge - inset) - cropYTop

print("Detected icon bounds: left=\(leftEdge) right=\(rightEdge) top=\(topEdge) bottom=\(bottomEdge) => crop=(\(cropX), \(cropYTop), \(cropW), \(cropH))")

// In AppKit/Cocoa, image coordinates have origin at bottom-left, whereas NSBitmapImageRep.colorAt uses top-left (y=0 at top)
let cocoaY = h - cropYTop - cropH
let srcRect = NSRect(x: cropX, y: cocoaY, width: cropW, height: cropH)

// Create 1024x1024 transparent RGBA canvas with macOS Big Sur+ Dock proportions (832x832 centered)
let canvasSize = 1024
let outRep = NSBitmapImageRep(
    bitmapDataPlanes: nil,
    pixelsWide: canvasSize,
    pixelsHigh: canvasSize,
    bitsPerSample: 8,
    samplesPerPixel: 4,
    hasAlpha: true,
    isPlanar: false,
    colorSpaceName: .deviceRGB,
    bytesPerRow: 0,
    bitsPerPixel: 0
)!

NSGraphicsContext.saveGraphicsState()
let ctx = NSGraphicsContext(bitmapImageRep: outRep)!
NSGraphicsContext.current = ctx
ctx.imageInterpolation = .high

// Clear fully transparent
NSColor.clear.setFill()
NSRect(x: 0, y: 0, width: canvasSize, height: canvasSize).fill()

let targetSize: CGFloat = 836
let pad = (CGFloat(canvasSize) - targetSize) / 2.0
let destRect = NSRect(x: pad, y: pad, width: targetSize, height: targetSize)
let cornerRadius = targetSize * 0.235 // match original rounded corner cleanly with zero checkerboard pixels

// Soft drop shadow outside the clipped icon
ctx.saveGraphicsState()
let shadow = NSShadow()
shadow.shadowColor = NSColor.black.withAlphaComponent(0.32)
shadow.shadowOffset = NSSize(width: 0, height: -14)
shadow.shadowBlurRadius = 26
shadow.set()
NSColor.white.setFill()
NSBezierPath(roundedRect: destRect, xRadius: cornerRadius, yRadius: cornerRadius).fill()
ctx.restoreGraphicsState()

// Clip to rounded rect and draw the cropped 3D icon cleanly
let clipPath = NSBezierPath(roundedRect: destRect, xRadius: cornerRadius, yRadius: cornerRadius)
clipPath.addClip()
srcImg.draw(in: destRect, from: srcRect, operation: .sourceOver, fraction: 1.0)

NSGraphicsContext.restoreGraphicsState()

guard let pngData = outRep.representation(using: .png, properties: [:]) else {
    fputs("Failed to encode PNG\n", stderr)
    exit(1)
}
try pngData.write(to: URL(fileURLWithPath: outPngPath))
print("Saved clean transparent icon to \(outPngPath)")

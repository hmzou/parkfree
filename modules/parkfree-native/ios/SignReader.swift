import CoreGraphics
import Foundation
import ImageIO
import Vision

/// Reads a photographed sign on the phone itself. Nothing is sent anywhere.
/// A `part` of a photo is given as shares of its width and height, from its top left corner.
enum SignReader {
  struct Line {
    let text: String
    /// Share of the width and height of what was read, from its top left corner
    let box: CGRect
  }

  struct NotAPhoto: Error {}

  /// Enough detail for a sign's small print from a few metres away
  private static let readingSize = 2400
  /// Small print is easier to read enlarged
  private static let closeUpSize: CGFloat = 1200
  /// Every detail of a 12-megapixel photo, without filling the memory with a larger one
  private static let fullSize = 4800

  static func text(at url: URL, part: CGRect?) throws -> [Line] {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.recognitionLanguages = ["fr-FR", "en-US"]
    // "7h-9h LUN-VEN" is no dictionary word, and must not be turned into one
    request.usesLanguageCorrection = false
    try VNImageRequestHandler(cgImage: picture(at: url, part: part)).perform([request])
    return (request.results ?? []).compactMap { line in
      guard let text = line.topCandidates(1).first?.string else { return nil }
      let box = line.boundingBox
      return Line(text: text, box: CGRect(x: box.minX, y: 1 - box.maxY, width: box.width, height: box.height))
    }
  }

  /// A small copy: width and height in two bytes each, low byte first, then red, green, blue for each pixel
  static func pixels(at url: URL, longSide: Int, part: CGRect?) throws -> Data {
    let image = try part.map { try cut($0, from: photo(at: url, longSide: fullSize)) } ?? photo(at: url, longSide: longSide)
    let context = try draw(image, scale: min(1, CGFloat(longSide) / CGFloat(max(image.width, image.height))))
    let (width, height) = (context.width, context.height)
    guard let colors = context.data?.bindMemory(to: UInt8.self, capacity: width * height * 4) else { throw NotAPhoto() }
    var out = Data(capacity: 4 + width * height * 3)
    for side in [width, height] { out.append(contentsOf: [UInt8(side & 0xff), UInt8(side >> 8)]) }
    for pixel in 0..<(width * height) { out.append(colors + pixel * 4, count: 3) }
    return out
  }

  private static func picture(at url: URL, part: CGRect?) throws -> CGImage {
    guard let part else { return try photo(at: url, longSide: readingSize) }
    let closeUp = try cut(part, from: photo(at: url, longSide: fullSize))
    let scale = closeUpSize / CGFloat(max(closeUp.width, closeUp.height))
    guard let enlarged = try draw(closeUp, scale: scale).makeImage() else { throw NotAPhoto() }
    return enlarged
  }

  /// The photo the right way up, its long side at most `longSide` pixels
  private static func photo(at url: URL, longSide: Int) throws -> CGImage {
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: longSide
    ]
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
          let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { throw NotAPhoto() }
    return image
  }

  private static func cut(_ part: CGRect, from image: CGImage) throws -> CGImage {
    let (width, height) = (CGFloat(image.width), CGFloat(image.height))
    let area = CGRect(x: part.minX * width, y: part.minY * height, width: part.width * width, height: part.height * height)
    guard let piece = image.cropping(to: area.integral) else { throw NotAPhoto() }
    return piece
  }

  private static func draw(_ image: CGImage, scale: CGFloat) throws -> CGContext {
    let width = max(1, Int((CGFloat(image.width) * scale).rounded()))
    let height = max(1, Int((CGFloat(image.height) * scale).rounded()))
    guard let space = CGColorSpace(name: CGColorSpace.sRGB),
          let context = CGContext(
            data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
            space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
          ) else { throw NotAPhoto() }
    context.interpolationQuality = .high
    context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
    return context
  }
}

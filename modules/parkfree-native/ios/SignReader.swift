import CoreGraphics
import Foundation
import ImageIO
import Vision

/// Reads a photographed sign on the phone itself. Nothing is sent anywhere.
enum SignReader {
  struct Line {
    let text: String
    /// Share of the photo's width and height, from its top left corner
    let box: CGRect
  }

  struct NotAPhoto: Error {}

  /// Enough detail for a sign's small print from a few metres away
  private static let readingSize = 2400

  static func text(at url: URL) throws -> [Line] {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.recognitionLanguages = ["fr-FR", "en-US"]
    // "7h-9h LUN-VEN" is no dictionary word, and must not be turned into one
    request.usesLanguageCorrection = false
    try VNImageRequestHandler(cgImage: photo(at: url, longSide: readingSize)).perform([request])
    return (request.results ?? []).compactMap { line in
      guard let text = line.topCandidates(1).first?.string else { return nil }
      let box = line.boundingBox
      return Line(text: text, box: CGRect(x: box.minX, y: 1 - box.maxY, width: box.width, height: box.height))
    }
  }

  /// A small copy: width and height in two bytes each, low byte first, then red, green, blue for each pixel
  static func pixels(at url: URL, longSide: Int) throws -> Data {
    let image = try photo(at: url, longSide: longSide)
    let (width, height) = (image.width, image.height)
    guard let space = CGColorSpace(name: CGColorSpace.sRGB),
          let context = CGContext(
            data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
            space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
          ) else { throw NotAPhoto() }
    context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
    guard let colors = context.data?.bindMemory(to: UInt8.self, capacity: width * height * 4) else { throw NotAPhoto() }
    var out = Data(capacity: 4 + width * height * 3)
    for side in [width, height] { out.append(contentsOf: [UInt8(side & 0xff), UInt8(side >> 8)]) }
    for pixel in 0..<(width * height) { out.append(colors + pixel * 4, count: 3) }
    return out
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
}

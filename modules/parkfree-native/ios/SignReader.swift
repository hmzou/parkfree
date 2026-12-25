import CoreGraphics
import Foundation
import ImageIO
import Vision

/// Reads a photographed sign on the phone itself. Nothing is sent anywhere.
enum SignReader {
  struct Line {
    let text: String
    /// Its top left corner and the ways from there to its top right and bottom left ones,
    /// as shares of the width and height of what was read
    let place: [Double]
  }

  /// A piece of a photo, possibly slanted, to be drawn as if it were seen from straight ahead
  struct Part {
    /// The top left corner and the ways from there to the top right and bottom left ones, as shares of the photo's sides
    let corner: CGPoint, across: CGPoint, down: CGPoint
    /// Its height for a width of 1
    let ratio: CGFloat

    init(_ numbers: [Double]) throws {
      guard numbers.count == 7, numbers[6] > 0 else { throw NotAPhoto() }
      corner = CGPoint(x: numbers[0], y: numbers[1])
      across = CGPoint(x: numbers[2], y: numbers[3])
      down = CGPoint(x: numbers[4], y: numbers[5])
      ratio = numbers[6]
    }
  }

  struct NotAPhoto: Error {}

  /// Every detail of a 12-megapixel photo, without filling the memory with a larger one
  private static let fullSize: CGFloat = 4800

  /// Small print is easier to read enlarged, so a part always gets the size asked for
  static func text(at url: URL, longSide: Int, part: Part?) throws -> [Line] {
    guard let part else { return try text(on: photo(at: url, longSide: longSide)) }
    guard let closeUp = try draw(part, of: url, longSide: CGFloat(longSide), enlarged: true).makeImage() else { throw NotAPhoto() }
    return try text(on: closeUp)
  }

  /// The lines on a grey picture, one byte for each pixel
  static func text(on grey: Data, width: Int) throws -> [Line] {
    guard width > 0, grey.count >= width, let provider = CGDataProvider(data: grey as CFData),
          let image = CGImage(
            width: width, height: grey.count / width, bitsPerComponent: 8, bitsPerPixel: 8, bytesPerRow: width,
            space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.none.rawValue),
            provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent
          ) else { throw NotAPhoto() }
    return try text(on: image)
  }

  /// A small copy: width and height in two bytes each, low byte first, then red, green, blue for each pixel
  static func pixels(at url: URL, longSide: Int, part: Part?) throws -> Data {
    let context = try part.map { try draw($0, of: url, longSide: CGFloat(longSide), enlarged: false) }
      ?? draw(photo(at: url, longSide: longSide))
    let (width, height) = (context.width, context.height)
    guard let colors = context.data?.bindMemory(to: UInt8.self, capacity: width * height * 4) else { throw NotAPhoto() }
    var out = Data(capacity: 4 + width * height * 3)
    for side in [width, height] { out.append(contentsOf: [UInt8(side & 0xff), UInt8(side >> 8)]) }
    for pixel in 0..<(width * height) { out.append(colors + pixel * 4, count: 3) }
    return out
  }

  /// A part of the photo as a picture to show, its colours this many times as light
  static func cutOut(of url: URL, longSide: Int, part: Part, light: Double) throws -> String {
    let context = try draw(part, of: url, longSide: CGFloat(longSide), enlarged: false)
    let size = context.bytesPerRow * context.height
    guard let colors = context.data?.bindMemory(to: UInt8.self, capacity: size) else { throw NotAPhoto() }
    let lighter = (0...255).map { UInt8(min(255, (Double($0) * light).rounded())) }
    for at in 0..<size { colors[at] = lighter[Int(colors[at])] }
    let file = NSMutableData()
    guard let image = context.makeImage(),
          let jpeg = CGImageDestinationCreateWithData(file, "public.jpeg" as CFString, 1, nil) else { throw NotAPhoto() }
    CGImageDestinationAddImage(jpeg, image, [kCGImageDestinationLossyCompressionQuality: 0.85] as CFDictionary)
    guard CGImageDestinationFinalize(jpeg) else { throw NotAPhoto() }
    return "data:image/jpeg;base64," + (file as Data).base64EncodedString()
  }

  private static func text(on image: CGImage) throws -> [Line] {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.recognitionLanguages = ["fr-FR", "en-US"]
    // "7h-9h LUN-VEN" is no dictionary word, and must not be turned into one
    request.usesLanguageCorrection = false
    try VNImageRequestHandler(cgImage: image).perform([request])
    return (request.results ?? []).compactMap { line in
      guard let text = line.topCandidates(1).first?.string else { return nil }
      let (left, right, below) = (line.topLeft, line.topRight, line.bottomLeft)
      return Line(text: text, place: [left.x, 1 - left.y, right.x - left.x, left.y - right.y, below.x - left.x, left.y - below.y].map(Double.init))
    }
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

  private static func canvas(width: CGFloat, height: CGFloat) throws -> CGContext {
    let (width, height) = (max(1, Int(width.rounded())), max(1, Int(height.rounded())))
    guard let space = CGColorSpace(name: CGColorSpace.sRGB),
          let context = CGContext(
            data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
            space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
          ) else { throw NotAPhoto() }
    context.interpolationQuality = .high
    return context
  }

  private static func draw(_ image: CGImage) throws -> CGContext {
    let context = try canvas(width: CGFloat(image.width), height: CGFloat(image.height))
    context.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
    return context
  }

  private static func draw(_ part: Part, of url: URL, longSide: CGFloat, enlarged: Bool) throws -> CGContext {
    // No larger a copy of the photo than this part needs
    let share = min(hypot(part.across.x, part.across.y) * max(1, part.ratio), hypot(part.down.x, part.down.y) / min(1, part.ratio))
    let image = try photo(at: url, longSide: Int(min(fullSize, max(960, 2 * longSide / max(share, 0.01)))))
    let (photoWidth, photoHeight) = (CGFloat(image.width), CGFloat(image.height))
    let across = CGPoint(x: part.across.x * photoWidth, y: part.across.y * photoHeight)
    let down = CGPoint(x: part.down.x * photoWidth, y: part.down.y * photoHeight)
    var width = longSide / max(1, part.ratio)
    if !enlarged { width = min(width, hypot(across.x, across.y), hypot(down.x, down.y) / part.ratio) }
    let context = try canvas(width: width, height: width * part.ratio)

    // From shares of the part to the photo, whose y points down like the sign's; drawing counts it from the bottom
    let toPhoto = CGAffineTransform(
      a: across.x, b: across.y, c: down.x, d: down.y, tx: part.corner.x * photoWidth, ty: part.corner.y * photoHeight
    )
    guard toPhoto.a * toPhoto.d != toPhoto.b * toPhoto.c else { throw NotAPhoto() }
    context.concatenate(
      CGAffineTransform(a: 1, b: 0, c: 0, d: -1, tx: 0, ty: photoHeight)
        .concatenating(toPhoto.inverted())
        .concatenating(CGAffineTransform(
          a: CGFloat(context.width), b: 0, c: 0, d: -CGFloat(context.height), tx: 0, ty: CGFloat(context.height)
        ))
    )
    context.draw(image, in: CGRect(x: 0, y: 0, width: photoWidth, height: photoHeight))
    return context
  }
}

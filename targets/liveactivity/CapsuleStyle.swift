import ImageIO
import SwiftUI
import UIKit
import WidgetKit

// The look shared by the Live Activity and the widgets.

// Hex -> Color. The app passes the viewer's accent and the capsule's gradient
// as hex strings, so the extension matches what they see in the app.
//
// Deliberately NOT named `accentColor` — `View` has a deprecated instance
// method `accentColor(_ accentColor: Color?) -> some View`, and inside any
// type conforming to `View`, Swift's unqualified name lookup finds that
// member first and stops looking, even though it doesn't type-check for a
// `String` argument. That shadowing silently breaks this helper at every
// call site inside a `View` body. Keep this name (or another that can't
// collide with `View`/`Widget`/`WidgetConfiguration` members) — don't rename
// it back to `accentColor`.
func colorFromHex(_ hex: String) -> Color {
  var s = hex.trimmingCharacters(in: .whitespacesAndNewlines)
  if s.hasPrefix("#") { s.removeFirst() }
  guard s.count == 6, let v = UInt32(s, radix: 16) else {
    return Color(.sRGB, red: 0xFC / 255, green: 0x6A / 255, blue: 0x5B / 255) // brand
  }
  return Color(
    .sRGB,
    red: Double((v >> 16) & 0xFF) / 255,
    green: Double((v >> 8) & 0xFF) / 255,
    blue: Double(v & 0xFF) / 255
  )
}

let brandGradient = ["#FC6A5B", "#B4377F", "#3A1E7A"]

/// A linear gradient laid out like CSS `linear-gradient(<angle>deg, ...)`, which
/// is what the app and the designs use.
struct CapsuleGradient: View {
  private let hex: [String]
  private let cssAngle: Double

  init(hex: [String]?, cssAngle: Double) {
    self.hex = (hex?.count ?? 0) >= 2 ? hex! : brandGradient
    self.cssAngle = cssAngle
  }

  var body: some View {
    GeometryReader { geo in
      let w = max(geo.size.width, 1)
      let h = max(geo.size.height, 1)
      let a = cssAngle * .pi / 180
      let dx = sin(a)
      let dy = -cos(a)
      let half = (abs(w * dx) + abs(h * dy)) / 2
      LinearGradient(
        colors: hex.map(colorFromHex),
        startPoint: UnitPoint(x: 0.5 - dx * half / w, y: 0.5 - dy * half / h),
        endPoint: UnitPoint(x: 0.5 + dx * half / w, y: 0.5 + dy * half / h)
      )
    }
  }
}

/// The capsule's cover at exactly `size`, or its gradient when there is none.
///
/// WidgetKit and ActivityKit reject images much larger than their slot and the
/// extension has about 30 MB, so the file is never decoded at full size and
/// nothing is cached.
struct CoverImage: View {
  private let file: String?
  private let gradient: [String]?
  private let size: CGSize
  private let cssAngle: Double
  private let scale: CGFloat

  init(file: String?, gradient: [String]?, size: CGSize, cssAngle: Double = 135, scale: CGFloat = 3) {
    self.file = file
    self.gradient = gradient
    self.size = size
    self.cssAngle = cssAngle
    self.scale = scale
  }

  /// Whether a cover would be drawn, so callers can pick the matching scrim.
  static func exists(_ file: String?) -> Bool {
    guard let source = source(file) else { return false }
    return CGImageSourceGetCount(source) > 0
      && CGImageSourceCopyPropertiesAtIndex(source, 0, nil) != nil
  }

  var hasCover: Bool { Self.exists(file) }

  var body: some View {
    Group {
      if let image = load() {
        photo(image)
      } else {
        CapsuleGradient(hex: gradient, cssAngle: cssAngle)
      }
    }
    .frame(width: size.width, height: size.height)
    .clipped()
    .accessibilityHidden(true)
  }

  @ViewBuilder
  private func photo(_ image: UIImage) -> some View {
    if #available(iOS 18.0, *) {
      Image(uiImage: image)
        .resizable()
        .widgetAccentedRenderingMode(.desaturated)
    } else {
      Image(uiImage: image).resizable()
    }
  }

  private static func source(_ file: String?) -> CGImageSource? {
    guard let file, let url = CapsuleStore.coverURL(file) else { return nil }
    return CGImageSourceCreateWithURL(url as CFURL, [kCGImageSourceShouldCache: false] as CFDictionary)
  }

  /// Downsample with ImageIO, then centre-crop to exactly `size * scale` pixels.
  private func load() -> UIImage? {
    let width = Int((size.width * scale).rounded())
    let height = Int((size.height * scale).rounded())
    guard width > 0, height > 0,
      let source = Self.source(file),
      let props = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
      let rawWidth = props[kCGImagePropertyPixelWidth] as? CGFloat,
      let rawHeight = props[kCGImagePropertyPixelHeight] as? CGFloat,
      rawWidth > 0, rawHeight > 0
    else { return nil }

    // EXIF orientations 5...8 are turned a quarter, which swaps the sides.
    let turned = (props[kCGImagePropertyOrientation] as? Int ?? 1) >= 5
    let pixelWidth = turned ? rawHeight : rawWidth
    let pixelHeight = turned ? rawWidth : rawHeight
    let fill = max(CGFloat(width) / pixelWidth, CGFloat(height) / pixelHeight)
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: Int((max(pixelWidth, pixelHeight) * min(fill, 1)).rounded(.up)),
    ]
    guard
      let thumb = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
      let space = CGColorSpace(name: CGColorSpace.sRGB),
      let context = CGContext(
        data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
        space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
    else { return nil }

    let ratio = max(CGFloat(width) / CGFloat(thumb.width), CGFloat(height) / CGFloat(thumb.height))
    let drawn = CGSize(width: CGFloat(thumb.width) * ratio, height: CGFloat(thumb.height) * ratio)
    context.interpolationQuality = .high
    context.draw(thumb, in: CGRect(
      x: (CGFloat(width) - drawn.width) / 2, y: (CGFloat(height) - drawn.height) / 2,
      width: drawn.width, height: drawn.height))
    guard let cropped = context.makeImage() else { return nil }
    return UIImage(cgImage: cropped, scale: scale, orientation: .up)
  }
}

/// Icons from the design, as template images in the extension's asset catalog.
struct CapsuleIcon: View {
  enum Kind {
    case logo, lock, open, camera

    fileprivate var asset: String {
      switch self {
      case .logo: return "LogoIcon"
      case .lock: return "LockIcon"
      case .open: return "OpenIcon"
      case .camera: return "CameraIcon"
      }
    }
  }

  private let kind: Kind
  private let size: CGFloat

  init(_ kind: Kind, size: CGFloat) {
    self.kind = kind
    self.size = size
  }

  var body: some View {
    Image(decorative: kind.asset)
      .renderingMode(.template)
      .resizable()
      .scaledToFit()
      .frame(width: size, height: size)
  }
}

enum CapsuleLink {
  static func capsule(_ id: String) -> URL { make("capsule/\(escaped(id))") }
  static func camera(_ id: String) -> URL { make("capsule/\(escaped(id))/camera") }
  static let create: URL = make("create")

  private static func escaped(_ id: String) -> String {
    id.addingPercentEncoding(withAllowedCharacters: .alphanumerics.union(CharacterSet(charactersIn: "-_"))) ?? ""
  }

  private static func make(_ path: String) -> URL {
    // The path is a literal plus escaped characters, so this always parses.
    URL(string: "capsule://\(path)") ?? URL(fileURLWithPath: "/")
  }
}

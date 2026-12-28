// Usage: frame <video> <out.png>. The first frame with rotation applied, the
// same AVAssetImageGenerator setup expo-video-thumbnails uses in the app.
import AVFoundation
import ImageIO

let args = CommandLine.arguments
let generator = AVAssetImageGenerator(asset: AVURLAsset(url: URL(fileURLWithPath: args[1])))
generator.appliesPreferredTrackTransform = true
generator.requestedTimeToleranceBefore = .zero
generator.requestedTimeToleranceAfter = .zero

func fail(_ message: String) -> Never {
  FileHandle.standardError.write(Data((message + "\n").utf8))
  exit(1)
}

do {
  let image = try generator.copyCGImage(at: .zero, actualTime: nil)
  let out = URL(fileURLWithPath: args[2]) as CFURL
  guard let destination = CGImageDestinationCreateWithURL(out, "public.png" as CFString, 1, nil) else {
    fail("cannot create \(args[2])")
  }
  CGImageDestinationAddImage(destination, image, nil)
  if !CGImageDestinationFinalize(destination) { fail("cannot write \(args[2])") }
} catch {
  fail(error.localizedDescription)
}

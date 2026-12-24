import ExpoModulesCore
import Foundation
import ImageIO
import WidgetKit

// Writes the data the home and lock screen widgets read from the App Group.
// Everything in it belongs to one user id (the `owner` file). Every check and
// change of that directory runs on one serial queue, so a write that finishes
// after sign-out can't pass the owner check and land behind clear().
public class ExpoWidgetStoreModule: Module {
  private static let queue = DispatchQueue(label: "com.markdickson.capsule.widgetstore")
  private static let maxCoverPixels = 1000

  // Ephemeral so signed URLs and their responses never reach a disk cache;
  // the resource timeout bounds the whole download, not just idle time.
  private static let session: URLSession = {
    let config = URLSessionConfiguration.ephemeral
    config.timeoutIntervalForRequest = 15
    config.timeoutIntervalForResource = 15
    return URLSession(configuration: config)
  }()

  // Widgets render while the phone is locked.
  private static let writeOptions: Data.WritingOptions = [
    .atomic, .completeFileProtectionUntilFirstUserAuthentication,
  ]

  public func definition() -> ModuleDefinition {
    Name("ExpoWidgetStore")

    Function("isAvailable") { () -> Bool in
      CapsuleStore.directory() != nil
    }

    AsyncFunction("beginUser") { (userId: String) in
      try Self.queue.sync { try Self.beginUser(userId) }
    }

    AsyncFunction("saveCover") { (userId: String, url: String, fileName: String) async -> Bool in
      await Self.saveCover(userId: userId, url: url, fileName: fileName)
    }

    AsyncFunction("writeSnapshot") { (userId: String, json: String, keepCovers: [String]) -> Bool in
      try Self.queue.sync {
        try Self.writeSnapshot(userId: userId, json: json, keepCovers: keepCovers)
      }
    }

    AsyncFunction("clear") {
      try Self.queue.sync {
        try Self.wipe()
        Self.reloadWidgets()
      }
    }
  }

  // MARK: - On the queue

  private static func isOwner(_ userId: String) -> Bool {
    guard !userId.isEmpty,
          let url = CapsuleStore.ownerURL(),
          let data = try? Data(contentsOf: url)
    else { return false }
    return data == Data(userId.utf8)
  }

  private static func beginUser(_ userId: String) throws {
    guard !userId.isEmpty,
          let directory = CapsuleStore.directory(),
          let ownerURL = CapsuleStore.ownerURL()
    else { return }
    if isOwner(userId) { return }

    // Another owner, or content with no owner at all: not this user's.
    let leftovers = (try? FileManager.default.contentsOfDirectory(atPath: directory.path)) ?? []
    let needsWipe = !leftovers.isEmpty
    if needsWipe { try wipe() }

    try createDirectory(directory)
    try Data(userId.utf8).write(to: ownerURL, options: writeOptions)
    if needsWipe { reloadWidgets() }
  }

  private static func writeSnapshot(userId: String, json: String, keepCovers: [String]) throws -> Bool {
    guard isOwner(userId),
          let directory = CapsuleStore.directory(),
          let url = CapsuleStore.snapshotURL()
    else { return false }

    let data = Data(json.utf8)
    // The decoder's own error can quote capsule data, so it isn't passed on.
    guard let snapshot = try? JSONDecoder().decode(WidgetSnapshot.self, from: data),
          snapshot.version == CapsuleStore.snapshotVersion
    else {
      throw Exception(name: "InvalidWidgetSnapshot", description: "Widget snapshot has the wrong shape")
    }

    let changed = (try? Data(contentsOf: url)) != data
    if changed {
      try data.write(to: url, options: writeOptions)
    }

    let covers = directory.appendingPathComponent("covers", isDirectory: true)
    let keep = Set(keepCovers)
    for name in (try? FileManager.default.contentsOfDirectory(atPath: covers.path)) ?? [] where !keep.contains(name) {
      try? FileManager.default.removeItem(at: covers.appendingPathComponent(name))
    }

    if changed { reloadWidgets() }
    return true
  }

  private static func wipe() throws {
    guard let directory = CapsuleStore.directory(),
          FileManager.default.fileExists(atPath: directory.path)
    else { return }
    try FileManager.default.removeItem(at: directory)
  }

  private static func createDirectory(_ url: URL) throws {
    try FileManager.default.createDirectory(
      at: url,
      withIntermediateDirectories: true,
      attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication]
    )
    // Other people's photos, rebuilt from the server: keep out of backups.
    if var root = CapsuleStore.directory() {
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      try? root.setResourceValues(values)
    }
  }

  private static func reloadWidgets() {
    WidgetCenter.shared.reloadAllTimelines()
  }

  // MARK: - Covers

  /// Never throws or logs: the URL is signed and grants access to the photo.
  private static func saveCover(userId: String, url: String, fileName: String) async -> Bool {
    guard let destination = CapsuleStore.coverURL(fileName) else { return false }

    // nil = still needs downloading.
    let early: Bool? = queue.sync {
      guard isOwner(userId) else { return false }
      return FileManager.default.fileExists(atPath: destination.path) ? true : nil
    }
    if let early = early { return early }

    guard let source = URL(string: url),
          let (data, response) = try? await session.data(from: source),
          (response as? HTTPURLResponse)?.statusCode == 200,
          let jpeg = downsampledJPEG(data)
    else { return false }

    return queue.sync {
      // The user may have signed out while this was downloading.
      guard isOwner(userId) else { return false }
      do {
        try createDirectory(destination.deletingLastPathComponent())
        try jpeg.write(to: destination, options: writeOptions)
        return true
      } catch {
        return false
      }
    }
  }

  private static func downsampledJPEG(_ data: Data) -> Data? {
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true, // EXIF orientation
      kCGImageSourceThumbnailMaxPixelSize: maxCoverPixels,
    ]
    guard let source = CGImageSourceCreateWithData(data as CFData, nil),
          let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
    else { return nil }

    let output = NSMutableData()
    guard let destination = CGImageDestinationCreateWithData(output, "public.jpeg" as CFString, 1, nil)
    else { return nil }
    CGImageDestinationAddImage(
      destination,
      image,
      [kCGImageDestinationLossyCompressionQuality: 0.8] as CFDictionary
    )
    guard CGImageDestinationFinalize(destination) else { return nil }
    return output as Data
  }
}

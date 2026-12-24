import Foundation

// Shared by the app (which writes the widget data) and the widget extension
// (which reads it) through the symlink in targets/liveactivity/. Foundation
// only, so it also compiles under plain swiftc for tests.

public enum CapsuleStore {
  public static let appGroup = "group.com.markdickson.capsule"
  public static let snapshotVersion = 1

  /// `<App Group container>/CapsuleWidgets`; nil without the entitlement.
  public static func directory() -> URL? {
    FileManager.default
      .containerURL(forSecurityApplicationGroupIdentifier: appGroup)?
      .appendingPathComponent("CapsuleWidgets", isDirectory: true)
  }

  public static func snapshotURL() -> URL? {
    directory()?.appendingPathComponent("snapshot.json", isDirectory: false)
  }

  public static func ownerURL() -> URL? {
    directory()?.appendingPathComponent("owner", isDirectory: false)
  }

  /// The name comes from JS, so anything that could leave covers/ is refused.
  public static func coverURL(_ fileName: String) -> URL? {
    let allowed = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._-"
    guard !fileName.isEmpty,
          !fileName.hasPrefix("."),
          fileName.unicodeScalars.allSatisfy({ allowed.unicodeScalars.contains($0) })
    else { return nil }
    return directory()?
      .appendingPathComponent("covers", isDirectory: true)
      .appendingPathComponent(fileName, isDirectory: false)
  }

  public static func readSnapshot() -> WidgetSnapshot? {
    guard let url = snapshotURL(),
          let data = try? Data(contentsOf: url),
          let snapshot = try? JSONDecoder().decode(WidgetSnapshot.self, from: data),
          snapshot.version == snapshotVersion
    else { return nil }
    return snapshot
  }
}

public struct WidgetSnapshot: Codable, Equatable {
  public var version: Int
  public var capsules: [WidgetCapsule]

  public init(version: Int = CapsuleStore.snapshotVersion, capsules: [WidgetCapsule]) {
    self.version = version
    self.capsules = capsules
  }
}

public struct WidgetCapsule: Codable, Equatable, Identifiable {
  public var id: String
  public var title: String
  /// "locked" | "opened"
  public var state: String
  /// "time" | "together" | "both"
  public var openMode: String
  public var opensAtMs: Double?
  public var progressFromMs: Double
  public var openedAtMs: Double?
  public var mediaCount: Int?
  public var canContribute: Bool
  public var addFromMs: Double?
  public var addUntilMs: Double?
  public var gradient: [String]
  public var coverFile: String?

  public init(
    id: String,
    title: String,
    state: String,
    openMode: String,
    opensAtMs: Double?,
    progressFromMs: Double,
    openedAtMs: Double?,
    mediaCount: Int?,
    canContribute: Bool,
    addFromMs: Double?,
    addUntilMs: Double?,
    gradient: [String],
    coverFile: String?
  ) {
    self.id = id
    self.title = title
    self.state = state
    self.openMode = openMode
    self.opensAtMs = opensAtMs
    self.progressFromMs = progressFromMs
    self.openedAtMs = openedAtMs
    self.mediaCount = mediaCount
    self.canContribute = canContribute
    self.addFromMs = addFromMs
    self.addUntilMs = addUntilMs
    self.gradient = gradient
    self.coverFile = coverFile
  }
}

public enum CapsuleTime {
  private static let hour: TimeInterval = 3_600
  private static let day: TimeInterval = 86_400

  /// Whole days left, rounded down like Home: 47 h is 1 day.
  public static func wholeDays(until: Date, from: Date) -> Int {
    Int(max(0, until.timeIntervalSince(from)) / day)
  }

  /// When the card's text next changes: 1 s after the whole-day number drops,
  /// or the deadline itself inside the last 24 h.
  public static func liveActivityStaleDate(deadline: Date, now: Date) -> Date {
    guard deadline.timeIntervalSince(now) > day else { return deadline }
    let days = wholeDays(until: deadline, from: now)
    return deadline.addingTimeInterval(-Double(days) * day + 1)
  }

  public static func duration(until: Date, from: Date) -> String {
    let seconds = max(0, until.timeIntervalSince(from))
    func phrase(_ n: Int, _ unit: String) -> String { "\(n) \(unit)\(n == 1 ? "" : "s")" }
    if seconds < hour { return phrase(max(1, Int(seconds / 60)), "minute") }
    if seconds < day { return phrase(Int(seconds / hour), "hour") }
    if seconds < 14 * day { return phrase(Int(seconds / day), "day") }
    if seconds < 63 * day { return phrase(Int(seconds / (7 * day)), "week") }
    return phrase(Int(seconds / (30 * day)), "month")
  }
}

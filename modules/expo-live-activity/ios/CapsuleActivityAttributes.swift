import ActivityKit
import Foundation

// SHARED TYPE — compiled into BOTH the app target (via
// ExpoLiveActivity.podspec) and the CapsuleLiveActivity widget extension
// (via targets/liveactivity/CapsuleActivityAttributes.swift, a symlink to
// this file). ActivityKit matches activities by concrete type: two
// separately-declared but identical structs in different modules do NOT
// interoperate, so this must stay a single source of truth.
@available(iOS 16.2, *)
public struct CapsuleActivityAttributes: ActivityAttributes {
  // Static — fixed for the activity's whole lifetime.
  public let capsuleId: String
  public let title: String
  /// The VIEWING member's own accent color (users.accent_color), not the
  /// owner's — it renders on their lock screen, and accent color is a
  /// per-user preference in this app.
  public let accentHex: String
  /// Lower bound of the progress bar.
  public let windowStart: Date
  /// What the countdown counts down to.
  public let deadline: Date
  /// Hex colours of the capsule's fallback cover.
  public let gradient: [String]?

  // Everything added after the first release is Optional: a card started by
  // the previous app version must still decode.
  public struct ContentState: Codable, Hashable {
    public var photoCount: Int
    public var memberCount: Int
    public var coverFile: String?
    /// "time" | "together" | "both"; nil = unknown, claim nothing about opening.
    public var openMode: String?
    public var opensAt: Date?
    /// Nil means true.
    public var canAdd: Bool?
    /// Overrides the attribute once the capsule's deadline is edited.
    public var deadline: Date?

    public init(
      photoCount: Int,
      memberCount: Int,
      coverFile: String? = nil,
      openMode: String? = nil,
      opensAt: Date? = nil,
      canAdd: Bool? = nil,
      deadline: Date? = nil
    ) {
      self.photoCount = photoCount
      self.memberCount = memberCount
      self.coverFile = coverFile
      self.openMode = openMode
      self.opensAt = opensAt
      self.canAdd = canAdd
      self.deadline = deadline
    }
  }

  public init(
    capsuleId: String,
    title: String,
    accentHex: String,
    windowStart: Date,
    deadline: Date,
    gradient: [String]? = nil
  ) {
    self.capsuleId = capsuleId
    self.title = title
    self.accentHex = accentHex
    self.windowStart = windowStart
    self.deadline = deadline
    self.gradient = gradient
  }
}

import ActivityKit
import ExpoModulesCore
import Foundation

struct LiveActivityStartConfig: Record {
  @Field var capsuleId: String = ""
  @Field var title: String = ""
  @Field var accentHex: String = "#FC6A5B"
  /// Epoch milliseconds — JS Date.getTime(), avoiding ISO-string parsing on
  /// the Swift side entirely.
  @Field var windowStartMs: Double = 0
  @Field var deadlineMs: Double = 0
  @Field var photoCount: Int?
  @Field var memberCount: Int?
  @Field var coverFile: String?
  @Field var openMode: String?
  @Field var opensAtMs: Double?
  @Field var canAdd: Bool = true
  @Field var gradient: [String] = []
}

struct LiveActivityStateConfig: Record {
  /// A null count keeps the number already on the card.
  @Field var photoCount: Int?
  @Field var memberCount: Int?
  @Field var coverFile: String?
  @Field var openMode: String?
  @Field var opensAtMs: Double?
  @Field var canAdd: Bool = true
  @Field var deadlineMs: Double = 0
}

private func date(epochMs: Double) -> Date {
  Date(timeIntervalSince1970: epochMs / 1000)
}

public class ExpoLiveActivityModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ExpoLiveActivity")

    // Both an OS-version check and the user's own system-wide setting. Callers
    // hide all UI when this is false, so no dead toggles.
    Function("isSupported") { () -> Bool in
      if #available(iOS 16.2, *) {
        return ActivityAuthorizationInfo().areActivitiesEnabled
      }
      return false
    }

    AsyncFunction("start") { (config: LiveActivityStartConfig) -> String? in
      guard #available(iOS 16.2, *) else { return nil }
      guard ActivityAuthorizationInfo().areActivitiesEnabled else { return nil }

      // Never run two activities for the same capsule.
      if let existing = Self.findActivity(capsuleId: config.capsuleId) {
        return existing.id
      }

      // Defensive: the widget's Text(timerInterval:) views use
      // windowStart...deadline, and Swift's `...` traps (fatal error) unless
      // lowerBound <= upperBound. Today's only caller (useLiveActivities.ts)
      // can't produce an inverted pair, but a future caller that does would
      // otherwise crash the widget extension on its very first render.
      guard config.windowStartMs < config.deadlineMs else { return nil }

      let deadline = date(epochMs: config.deadlineMs)
      let attributes = CapsuleActivityAttributes(
        capsuleId: config.capsuleId,
        title: config.title,
        accentHex: config.accentHex,
        windowStart: date(epochMs: config.windowStartMs),
        deadline: deadline,
        gradient: config.gradient
      )
      let state = CapsuleActivityAttributes.ContentState(
        photoCount: config.photoCount ?? 0,
        memberCount: config.memberCount ?? 0,
        coverFile: config.coverFile,
        openMode: config.openMode,
        opensAt: config.opensAtMs.map { date(epochMs: $0) },
        canAdd: config.canAdd
      )

      // staleDate only makes iOS re-render the card as stale when its text is
      // due to change. It does not remove it; the next reconcile pass does.
      let content = ActivityContent(
        state: state,
        staleDate: CapsuleTime.liveActivityStaleDate(deadline: deadline, now: Date())
      )

      let activity = try Activity.request(
        attributes: attributes,
        content: content,
        pushType: nil // no push-to-start; see the spec's non-goals
      )
      return activity.id
    }

    AsyncFunction("update") { (capsuleId: String, config: LiveActivityStateConfig) in
      guard #available(iOS 16.2, *) else { return }
      guard let activity = Self.findActivity(capsuleId: capsuleId) else { return }
      let current = activity.content.state

      // A deadline at or before windowStart would trap the widget's
      // windowStart...deadline range, so keep what the card already has.
      let requested = date(epochMs: config.deadlineMs)
      let override = requested > activity.attributes.windowStart ? requested : current.deadline

      let state = CapsuleActivityAttributes.ContentState(
        photoCount: config.photoCount ?? current.photoCount,
        memberCount: config.memberCount ?? current.memberCount,
        coverFile: config.coverFile,
        openMode: config.openMode,
        opensAt: config.opensAtMs.map { date(epochMs: $0) },
        canAdd: config.canAdd,
        deadline: override
      )
      let staleDate = CapsuleTime.liveActivityStaleDate(
        deadline: override ?? activity.attributes.deadline,
        now: Date()
      )
      await activity.update(ActivityContent(state: state, staleDate: staleDate))
    }

    AsyncFunction("end") { (capsuleId: String, immediate: Bool) in
      guard #available(iOS 16.2, *) else { return }
      guard let activity = Self.findActivity(capsuleId: capsuleId) else { return }
      await activity.end(nil, dismissalPolicy: immediate ? .immediate : .default)
    }

    // Truth for "what's running" — read from the OS, never mirrored in JS,
    // because iOS can dismiss an activity without telling the app.
    AsyncFunction("listActive") { () -> [String] in
      guard #available(iOS 16.2, *) else { return [] }
      return Activity<CapsuleActivityAttributes>.activities.map { $0.attributes.capsuleId }
    }
  }

  @available(iOS 16.2, *)
  private static func findActivity(capsuleId: String) -> Activity<CapsuleActivityAttributes>? {
    Activity<CapsuleActivityAttributes>.activities.first { $0.attributes.capsuleId == capsuleId }
  }
}

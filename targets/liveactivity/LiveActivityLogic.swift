import Foundation

// What the Live Activity says and offers at a given moment. Foundation only, so
// it can be checked with plain swiftc.
//
// Every decision compares dates with `now`, never `context.isStale`: iOS also
// re-renders a card for updates and appearance changes, and a card started by
// the previous version may carry any stale date.

/// Everything the views draw, with no ActivityKit types so fixtures can render it.
struct LiveActivityModel {
  var capsuleId: String
  var title: String
  var accentHex: String
  var windowStart: Date
  /// The effective uploads deadline.
  var deadline: Date
  var gradient: [String]? = nil
  var photoCount: Int
  var memberCount: Int
  var coverFile: String? = nil
  /// "time" | "together" | "both"; nil = unknown.
  var openMode: String? = nil
  var opensAt: Date? = nil
  var canAdd: Bool = true
  var now: Date

  enum Phase { case adding, ready, closed, waiting }

  /// A time shown either as words or as a system-ticked timer.
  enum TimeText: Equatable {
    case words(String)
    case timer(ClosedRange<Date>)
  }

  enum Action { case add, open }
  enum Bar: Equatable { case running, ready, closed }

  /// iOS re-renders at exactly the stale date, which may land a hair early.
  private static let tolerance: TimeInterval = 1

  private func passed(_ date: Date) -> Bool {
    date.timeIntervalSince(now) <= Self.tolerance
  }

  var phase: Phase {
    // Only a date-only capsule is known to be open once its date has passed.
    if openMode == "time", let opensAt, passed(opensAt) { return .ready }
    guard passed(deadline) else { return .adding }
    return addingOutlastsDeadline ? .waiting : .closed
  }

  /// A date-and-together capsule with no lock date: its "deadline" is only the
  /// unlock date, and members keep adding past it until everyone is together.
  private var addingOutlastsDeadline: Bool {
    guard openMode == "both", let opensAt else { return false }
    return abs(deadline.timeIntervalSince(opensAt)) < Self.tolerance
  }

  /// Nil when the window is inverted: `a...b` traps if a > b, and a trap takes
  /// the whole extension down.
  var progressRange: ClosedRange<Date>? {
    windowStart < deadline ? windowStart...deadline : nil
  }

  /// The lower bound is a fixed past date (never `Date()`), and is always below
  /// the deadline, even for a window that starts in the future or is inverted.
  private var timerRange: ClosedRange<Date> {
    min(windowStart, deadline.addingTimeInterval(-86_400))...deadline
  }

  private var timeLeft: TimeText {
    let days = Int(max(0, deadline.timeIntervalSince(now)) / 86_400)
    return days >= 1 ? .words(days == 1 ? "1 day" : "\(days) days") : .timer(timerRange)
  }

  /// Lock screen headline, and the Island's time.
  var headline: TimeText {
    switch phase {
    case .adding: return timeLeft
    case .ready: return .words("It’s time")
    case .closed: return .words("Sealed")
    case .waiting: return .words("Get together")
    }
  }

  /// The headline, shortened where the Island has no room for it.
  var islandTime: TimeText {
    phase == .waiting ? .words("Together") : headline
  }

  private var inside: String? {
    photoCount > 0 ? "\(photoCount) \(photoCount == 1 ? "memory" : "memories")" : nil
  }

  func line2(calendar: Calendar = .current, locale: Locale = .current) -> String {
    switch phase {
    case .adding:
      let lead =
        addingOutlastsDeadline
        ? "until you can open it" : canAdd ? "left to add" : "until adding closes"
      return [lead, inside].compactMap { $0 }.joined(separator: " · ")
    case .ready:
      if photoCount <= 0 { return "Your capsule is ready" }
      return photoCount == 1 ? "1 memory is ready" : "\(photoCount) memories are ready"
    case .waiting:
      return ["opens when you’re together", inside].compactMap { $0 }.joined(separator: " · ")
    case .closed:
      let closed = "Adding has closed"
      let future = opensAt.flatMap { passed($0) ? nil : $0 }
      switch openMode {
      case "time":
        guard let future else { return closed }
        return "\(closed) · opens \(opening(future, calendar, locale))"
      case "both":
        guard let future else { return "\(closed) · opens when you’re together" }
        return "\(closed) · opens \(opening(future, calendar, locale)), once you’re together"
      case "together":
        return "\(closed) · opens when you’re together"
      default:
        return closed
      }
    }
  }

  /// "Jan 3", or "at 7:00 PM" when it is later today.
  private func opening(_ date: Date, _ calendar: Calendar, _ locale: Locale) -> String {
    let formatter = DateFormatter()
    formatter.calendar = calendar
    formatter.timeZone = calendar.timeZone
    if calendar.isDate(date, inSameDayAs: now) {
      // The viewer's locale, so 12/24-hour follows their setting.
      formatter.locale = locale
      formatter.dateStyle = .none
      formatter.timeStyle = .short
      return "at \(formatter.string(from: date))"
    }
    // The rest of the copy is English, so the month is too.
    formatter.locale = Locale(identifier: "en_US")
    formatter.dateFormat = "MMM d"
    return formatter.string(from: date)
  }

  var action: Action? {
    switch phase {
    case .adding: return canAdd ? .add : nil
    case .ready: return .open
    case .closed: return nil
    case .waiting: return canAdd ? .add : nil
    }
  }

  var bar: Bar {
    switch phase {
    case .adding: return .running
    case .ready: return .ready
    case .closed, .waiting: return .closed
    }
  }

  /// "86 memories · 42 people" in the expanded Island; a zero is never printed.
  var islandCounts: String {
    let people = memberCount > 0 ? "\(memberCount) \(memberCount == 1 ? "person" : "people")" : nil
    return [inside, people].compactMap { $0 }.joined(separator: " · ")
  }

  /// Under the Island's time; only while it is counting down.
  var islandCaption: String? {
    guard phase == .adding else { return nil }
    if addingOutlastsDeadline { return "until opening" }
    return canAdd ? "left to add" : "until closed"
  }

  /// What VoiceOver says for the Island's ring.
  var spokenTime: String {
    switch phase {
    case .adding:
      let seconds = Int(max(0, deadline.timeIntervalSince(now)))
      let left: String
      if seconds >= 86_400 {
        let d = seconds / 86_400
        left = d == 1 ? "1 day" : "\(d) days"
      } else if seconds >= 3_600 {
        let h = seconds / 3_600
        left = h == 1 ? "1 hour" : "\(h) hours"
      } else {
        let m = max(1, seconds / 60)
        left = m == 1 ? "1 minute" : "\(m) minutes"
      }
      if addingOutlastsDeadline { return "\(left) until you can open it" }
      return canAdd ? "\(left) left to add" : "\(left) until adding closes"
    case .ready: return "It’s time to open"
    case .closed: return "Sealed"
    case .waiting: return "Get together to open"
    }
  }
}

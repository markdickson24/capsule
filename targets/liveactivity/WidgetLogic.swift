import Foundation

// What the widgets show, as pure functions of a capsule and a date. Every
// function takes the date (the timeline entry's), never the clock, because a
// widget is rendered ahead of time. Tested by src/lib/widgetContract.test.ts.

enum WidgetDisplay: Equatable {
  case countdown(Date)
  case opened
  case together
}

struct CountdownUnit: Equatable {
  let value: Int
  let unit: String
}

enum WidgetLine: Equatable {
  case text(String)
  /// Under an hour a static string would go stale: "Opens in" plus a ticking timer.
  case opensTimer(Date)
}

struct WidgetBadge: Equatable {
  let isOpen: Bool
  let text: String
}

enum WidgetLogic {
  static let hour: TimeInterval = 3600
  static let day: TimeInterval = 86_400
  static let maxEntries = 30
  static let reloadAfter: TimeInterval = 12 * 3600
  static let togetherLine = "Opens when you’re together"
  static let openNowLine = "Open now"

  static func date(_ ms: Double?) -> Date? {
    ms.map { Date(timeIntervalSince1970: $0 / 1000) }
  }

  static func display(_ c: WidgetCapsule, at now: Date) -> WidgetDisplay {
    if c.state == "opened" { return .opened }
    // A together capsule's date is a placeholder, so it is never read.
    guard c.openMode != "together", let opensAt = date(c.opensAtMs) else { return .together }
    if opensAt > now { return .countdown(opensAt) }
    // `both` past its date still waits for everyone to be in one place.
    return c.openMode == "time" ? .opened : .together
  }

  static func openedAt(_ c: WidgetCapsule, at now: Date) -> Date? {
    guard display(c, at: now) == .opened else { return nil }
    if let opened = date(c.openedAtMs) { return opened }
    return c.openMode == "time" ? date(c.opensAtMs) : nil
  }

  /// Countdowns by date, then together, then opened (newest first).
  static func ordered(_ capsules: [WidgetCapsule], at now: Date) -> [WidgetCapsule] {
    func key(_ c: WidgetCapsule) -> (Int, TimeInterval) {
      switch display(c, at: now) {
      case .countdown(let opensAt): return (0, opensAt.timeIntervalSince1970)
      case .together: return (1, 0)
      case .opened: return (2, -(openedAt(c, at: now)?.timeIntervalSince1970 ?? 0))
      }
    }
    return capsules.sorted { a, b in
      let x = key(a), y = key(b)
      return x == y ? a.id < b.id : x < y
    }
  }

  /// The small widget leads with a capsule that opened in the last day: it is
  /// the news, and the small size has no list to put it in.
  static func hero(_ capsules: [WidgetCapsule], small: Bool, at now: Date) -> WidgetCapsule? {
    let list = ordered(capsules, at: now)
    if small {
      let justOpened = list.first { c in
        guard let opened = openedAt(c, at: now) else { return false }
        let age = now.timeIntervalSince(opened)
        return age >= 0 && age < day
      }
      if let justOpened { return justOpened }
    }
    return list.first
  }

  /// The large widget's two rows under the hero.
  static func rows(_ capsules: [WidgetCapsule], at now: Date) -> [WidgetCapsule] {
    Array(ordered(capsules, at: now).dropFirst().prefix(2))
  }

  /// Mirrors the media INSERT policy: owner or contributor, inside the window.
  static func canAdd(_ c: WidgetCapsule, at now: Date) -> Bool {
    guard c.canContribute, display(c, at: now) != .opened else { return false }
    if let from = date(c.addFromMs), now < from { return false }
    if let until = date(c.addUntilMs), now >= until { return false }
    return true
  }

  static func addTarget(_ capsules: [WidgetCapsule], at now: Date) -> WidgetCapsule? {
    ordered(capsules, at: now).first { canAdd($0, at: now) }
  }

  /// Days and hours, rounded down. Nil under 24 h: show a ticking timer instead.
  static func countdownUnits(until opensAt: Date, from now: Date) -> [CountdownUnit]? {
    let days = CapsuleTime.wholeDays(until: opensAt, from: now)
    guard days >= 1 else { return nil }
    let left = opensAt.timeIntervalSince(now) - Double(days) * day
    let hours = max(0, Int(left / hour))
    var units = [CountdownUnit(value: days, unit: days == 1 ? "day" : "days")]
    if hours > 0 { units.append(CountdownUnit(value: hours, unit: hours == 1 ? "hr" : "hrs")) }
    return units
  }

  /// The lock screen ring's one unit. Nil under an hour: show a timer.
  static func ringUnit(until opensAt: Date, from now: Date) -> CountdownUnit? {
    if let first = countdownUnits(until: opensAt, from: now)?.first { return first }
    let hours = Int(opensAt.timeIntervalSince(now) / hour)
    return hours >= 1 ? CountdownUnit(value: hours, unit: hours == 1 ? "hr" : "hrs") : nil
  }

  /// Bounds for `Text(timerInterval:)`. The start is a fixed date in the past: a
  /// start after "now" (adding not begun yet) would freeze the timer, and a
  /// range with start >= end traps.
  static func timerRange(_ c: WidgetCapsule, until opensAt: Date) -> ClosedRange<Date> {
    let from = date(c.progressFromMs) ?? opensAt
    return min(from, opensAt.addingTimeInterval(-day))...opensAt
  }

  static func progress(_ c: WidgetCapsule, at now: Date) -> Double {
    guard case .countdown(let opensAt) = display(c, at: now) else { return 1 }
    let from = date(c.progressFromMs) ?? opensAt
    guard from < opensAt else { return 0 }
    return min(1, max(0, now.timeIntervalSince(from) / opensAt.timeIntervalSince(from)))
  }

  /// An unknown or zero count is never printed as a number.
  static func badge(_ c: WidgetCapsule, compact: Bool, at now: Date) -> WidgetBadge {
    if display(c, at: now) == .opened { return WidgetBadge(isOpen: true, text: "Open") }
    guard let n = c.mediaCount, n > 0 else { return WidgetBadge(isOpen: false, text: "Locked") }
    return WidgetBadge(isOpen: false, text: compact ? "\(n)" : "\(n) inside")
  }

  static func openedLine(_ c: WidgetCapsule) -> String {
    guard let n = c.mediaCount, n > 0 else { return openNowLine }
    return n == 1 ? "1 memory to see" : "\(n) memories to see"
  }

  /// Under a row's or the rectangular widget's title.
  static func subtitle(_ c: WidgetCapsule, at now: Date) -> WidgetLine {
    switch display(c, at: now) {
    case .opened: return .text(openNowLine)
    case .together: return .text(togetherLine)
    case .countdown(let opensAt):
      if opensAt.timeIntervalSince(now) < hour { return .opensTimer(opensAt) }
      return .text("Opens in \(CapsuleTime.duration(until: opensAt, from: now))")
    }
  }

  static func accessibilityText(_ c: WidgetCapsule, at now: Date) -> String {
    var parts = [c.title]
    switch display(c, at: now) {
    case .opened: parts.append(openedLine(c))
    case .together: parts.append("opens when you’re together")
    case .countdown(let opensAt):
      parts.append("opens in \(CapsuleTime.duration(until: opensAt, from: now))")
    }
    if display(c, at: now) != .opened, let n = c.mediaCount, n > 0 { parts.append("\(n) inside") }
    return parts.joined(separator: ", ")
  }

  /// When the widgets need a new rendering over the next day: every moment a
  /// selection or an add button changes, then every change of a shown number.
  static func entryDates(_ capsules: [WidgetCapsule], from now: Date) -> [Date] {
    let end = now.addingTimeInterval(day)
    func inWindow(_ d: Date) -> Bool { d > now && d <= end }

    var boundaries: [Date] = []
    for c in capsules {
      let opensAt = c.openMode == "together" ? nil : date(c.opensAtMs)
      let opened = c.state == "opened" ? date(c.openedAtMs) : (c.openMode == "time" ? opensAt : nil)
      // One second past, so rounding can never leave the old state showing.
      let moments = [opensAt, date(c.addFromMs), date(c.addUntilMs), opened?.addingTimeInterval(day)]
      boundaries += moments.compactMap { $0?.addingTimeInterval(1) }.filter(inWindow)
    }

    var ticks: [Date] = []
    let counting = ordered(capsules, at: now).compactMap { c -> Date? in
      if case .countdown(let opensAt) = display(c, at: now) { return opensAt }
      return nil
    }
    // The first two can each be the hero within the day (hours matter); the
    // next two are only ever rows, which change when their wording does.
    for (index, opensAt) in counting.prefix(4).enumerated() {
      let first = floor(opensAt.timeIntervalSince(end) / hour)
      let last = floor(opensAt.timeIntervalSince(now) / hour)
      for k in stride(from: max(1, first), through: max(0, last), by: 1) {
        // Aligned to the opening, not the clock, so whole units flip on time.
        let tick = opensAt.addingTimeInterval(-k * hour + 1)
        guard inWindow(tick) else { continue }
        if index >= 2 && CapsuleTime.duration(until: opensAt, from: tick)
          == CapsuleTime.duration(until: opensAt, from: tick.addingTimeInterval(-2)) { continue }
        ticks.append(tick)
      }
    }

    // Over the cap, boundaries win and then the soonest ticks: the timeline is
    // reloaded after 12 h anyway.
    var chosen = [now]
    for d in boundaries.sorted() + ticks.sorted() where chosen.count < maxEntries {
      if !chosen.contains(where: { abs($0.timeIntervalSince(d)) < 1 }) { chosen.append(d) }
    }
    return chosen.sorted()
  }
}

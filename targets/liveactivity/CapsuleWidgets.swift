import SwiftUI
import WidgetKit

// Home screen and lock screen widgets. What they show is decided in
// WidgetLogic.swift; the views take an entry and a family, so they can also be
// hosted outside WidgetKit (pass `hosted: true` to draw the background inline).

// MARK: - Timeline

struct CapsuleWidgetEntry: TimelineEntry {
  let date: Date
  /// Empty when signed out or with no capsules: both show "Start a capsule".
  let capsules: [WidgetCapsule]
}

struct CapsuleWidgetProvider: TimelineProvider {
  // The gallery and placeholder show the real data too: no sample capsules ship.
  private func entry(at date: Date) -> CapsuleWidgetEntry {
    CapsuleWidgetEntry(date: date, capsules: CapsuleStore.readSnapshot()?.capsules ?? [])
  }

  func placeholder(in context: Context) -> CapsuleWidgetEntry { entry(at: Date()) }

  func getSnapshot(in context: Context, completion: @escaping (CapsuleWidgetEntry) -> Void) {
    completion(entry(at: Date()))
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<CapsuleWidgetEntry>) -> Void) {
    let now = Date()
    let capsules = entry(at: now).capsules
    let entries = WidgetLogic.entryDates(capsules, from: now).map {
      CapsuleWidgetEntry(date: $0, capsules: capsules)
    }
    completion(Timeline(entries: entries, policy: .after(now.addingTimeInterval(WidgetLogic.reloadAfter))))
  }
}

// MARK: - Widgets

struct CapsuleCountdownWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "CapsuleCountdown", provider: CapsuleWidgetProvider()) { entry in
      CountdownEntryView(entry: entry)
    }
    .configurationDisplayName("Next capsule")
    .description("The time left until your next capsule opens.")
    .supportedFamilies([
      .systemSmall, .systemMedium, .systemLarge, .accessoryCircular, .accessoryRectangular,
    ])
    .withoutSystemMargins()
  }
}

struct CapsuleAddPhotoWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "CapsuleAddPhoto", provider: CapsuleWidgetProvider()) { entry in
      AddPhotoWidgetView(entry: entry)
    }
    .configurationDisplayName("Add a photo")
    .description("Open the camera for your next capsule.")
    .supportedFamilies([.accessoryCircular])
    .withoutSystemMargins()
  }
}

private extension WidgetConfiguration {
  // The covers run to the edges and each layout has its own padding.
  func withoutSystemMargins() -> some WidgetConfiguration {
    if #available(iOS 17.0, *) {
      return contentMarginsDisabled()
    }
    return self
  }
}

private struct CountdownEntryView: View {
  @Environment(\.widgetFamily) private var family
  let entry: CapsuleWidgetEntry

  var body: some View {
    CountdownWidgetView(entry: entry, family: family)
  }
}

private struct WidgetBackdrop<Backdrop: View>: ViewModifier {
  let hosted: Bool
  let backdrop: Backdrop

  func body(content: Content) -> some View {
    if #available(iOS 17.0, *), !hosted {
      // As the container background, tinted and clear home screens can drop it.
      content.containerBackground(for: .widget) { backdrop }
    } else {
      ZStack {
        backdrop
        content
      }
    }
  }
}

// MARK: - Countdown widget

struct CountdownWidgetView: View {
  let entry: CapsuleWidgetEntry
  let family: WidgetFamily
  var hosted = false

  private var hero: WidgetCapsule? {
    WidgetLogic.hero(entry.capsules, small: family == .systemSmall, at: entry.date)
  }

  var body: some View {
    switch family {
    case .accessoryCircular:
      RingWidgetContent(capsule: hero, date: entry.date)
        .modifier(WidgetBackdrop(hosted: hosted, backdrop: Color.clear))
        .widgetURL(heroURL)
    case .accessoryRectangular:
      RectangularWidgetContent(capsule: hero, date: entry.date)
        .modifier(WidgetBackdrop(hosted: hosted, backdrop: Color.clear))
        .widgetURL(heroURL)
    default:
      HomeWidgetContent(hero: hero, rows: rows, date: entry.date, family: family)
        .modifier(WidgetBackdrop(
          hosted: hosted,
          backdrop: HomeWidgetBackdrop(hero: hero, split: !rows.isEmpty)))
        .widgetURL(heroURL)
    }
  }

  private var rows: [WidgetCapsule] {
    family == .systemLarge ? WidgetLogic.rows(entry.capsules, at: entry.date) : []
  }

  private var heroURL: URL {
    hero.map { CapsuleLink.capsule($0.id) } ?? CapsuleLink.create
  }
}

private enum WidgetMetrics {
  static let ink = Color(.sRGB, white: 10 / 255, opacity: 1)
  static let dimmed = Color.white.opacity(0.75)
  /// The large widget's cover, as a share of its height.
  static let largeHero: CGFloat = 216 / 354

  /// Widgets run from 141 to 170 pt (small) to 364×382 (large) across iPhones.
  static func scale(_ size: CGSize, _ family: WidgetFamily) -> CGFloat {
    let design: CGSize
    switch family {
    case .systemSmall: design = CGSize(width: 158, height: 158)
    case .systemMedium: design = CGSize(width: 338, height: 158)
    default: design = CGSize(width: 338, height: 354)
    }
    return min(1.1, max(0.85, min(size.width / design.width, size.height / design.height)))
  }
}

private struct HomeWidgetBackdrop: View {
  @Environment(\.displayScale) private var displayScale
  let hero: WidgetCapsule?
  /// Large with rows: the cover stops above them.
  let split: Bool

  var body: some View {
    GeometryReader { geo in
      if let hero {
        let height = split ? (geo.size.height * WidgetMetrics.largeHero).rounded() : geo.size.height
        VStack(spacing: 0) {
          art(hero, CGSize(width: geo.size.width, height: height))
          if split { WidgetMetrics.ink }
        }
      } else {
        CapsuleGradient(hex: brandGradient, cssAngle: 135)
      }
    }
  }

  private func art(_ capsule: WidgetCapsule, _ size: CGSize) -> some View {
    // A bare gradient is already dark enough for most of the card.
    let covered = CoverImage.exists(capsule.coverFile)
    return ZStack {
      CoverImage(file: capsule.coverFile, gradient: capsule.gradient, size: size, scale: displayScale)
      LinearGradient(
        stops: [
          .init(color: .black.opacity(covered ? 0.32 : 0.1), location: 0),
          .init(color: .black.opacity(covered ? 0.12 : 0), location: 0.4),
          .init(color: .black.opacity(covered ? 0.85 : 0.45), location: 1),
        ],
        startPoint: .top, endPoint: .bottom)
    }
    .frame(width: size.width, height: size.height)
  }
}

private struct HomeWidgetContent: View {
  @Environment(\.widgetRenderingMode) private var renderingMode
  @Environment(\.displayScale) private var displayScale
  let hero: WidgetCapsule?
  let rows: [WidgetCapsule]
  let date: Date
  let family: WidgetFamily

  /// Tinted, clear and StandBy night modes: only alpha survives, so solid white
  /// shapes with dark content would turn into blank blobs.
  private var flat: Bool { renderingMode != .fullColor }

  var body: some View {
    GeometryReader { geo in
      let s = WidgetMetrics.scale(geo.size, family)
      Group {
        if let hero {
          if rows.isEmpty {
            heroContent(hero, s)
          } else {
            VStack(spacing: 0) {
              heroContent(hero, s)
                .frame(height: (geo.size.height * WidgetMetrics.largeHero).rounded())
              rowList(s)
            }
          }
        } else {
          emptyContent(s)
        }
      }
      .frame(width: geo.size.width, height: geo.size.height)
    }
    .foregroundStyle(.white)
  }

  private func emptyContent(_ s: CGFloat) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      CapsuleIcon(.logo, size: 28 * s)
      Spacer(minLength: 4)
      Text("Start a capsule")
        .font(.system(size: 16 * s, weight: .bold))
        .lineLimit(1)
        .minimumScaleFactor(0.8)
      Text("Lock photos until a day you pick")
        .font(.system(size: 12 * s, weight: .medium))
        .lineLimit(2)
        .minimumScaleFactor(0.85)
        .padding(.top, 2)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    .padding((family == .systemSmall ? 14 : 16) * s)
    .accessibilityElement(children: .combine)
  }

  private func heroContent(_ capsule: WidgetCapsule, _ s: CGFloat) -> some View {
    let small = family == .systemSmall
    let badge = WidgetLogic.badge(capsule, compact: small, at: date)
    return VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: 4) {
        CapsuleIcon(badge.isOpen ? .open : .lock, size: 11 * s)
        Text(badge.text).font(.system(size: 12 * s, weight: .semibold)).lineLimit(1)
      }
      .padding(EdgeInsets(top: 4, leading: 7, bottom: 4, trailing: 9))
      .background(
        RoundedRectangle(cornerRadius: 12, style: .continuous)
          .fill(flat ? Color.white.opacity(0.15) : Color.black.opacity(0.5)))
      .accessibilityHidden(true)
      Spacer(minLength: 4)
      HStack(alignment: .bottom, spacing: 8) {
        heroText(capsule, s)
          .frame(maxWidth: .infinity, alignment: .leading)
          .accessibilityElement(children: .ignore)
          .accessibilityLabel(WidgetLogic.accessibilityText(capsule, at: date))
        if !small && WidgetLogic.canAdd(capsule, at: date) {
          cameraButton(capsule, size: (family == .systemMedium ? 48 : 52) * s)
        }
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    .padding((small ? 14 : 16) * s)
  }

  @ViewBuilder
  private func heroText(_ capsule: WidgetCapsule, _ s: CGFloat) -> some View {
    switch WidgetLogic.display(capsule, at: date) {
    case .countdown(let opensAt):
      VStack(alignment: .leading, spacing: 0) {
        countdown(capsule, until: opensAt, s)
        Text(capsule.title)
          .font(.system(size: titleSize * s, weight: .semibold))
          .lineLimit(1)
      }
    case .opened:
      statusText(capsule.title, WidgetLogic.openedLine(capsule), s)
    case .together:
      statusText(capsule.title, WidgetLogic.togetherLine, s)
    }
  }

  private var titleSize: CGFloat {
    switch family {
    case .systemSmall: return 13
    case .systemMedium: return 15
    default: return 17
    }
  }

  private func statusText(_ title: String, _ line: String, _ s: CGFloat) -> some View {
    VStack(alignment: .leading, spacing: 2) {
      Text(title).font(.system(size: 17 * s, weight: .bold)).lineLimit(1)
      Text(line)
        .font(.system(size: 12 * s, weight: .medium))
        .foregroundStyle(WidgetMetrics.dimmed)
        .lineLimit(family == .systemSmall ? 2 : 1)
        .minimumScaleFactor(0.85)
    }
  }

  @ViewBuilder
  private func countdown(_ capsule: WidgetCapsule, until opensAt: Date, _ s: CGFloat) -> some View {
    let number: CGFloat = (family == .systemSmall ? 40 : family == .systemMedium ? 38 : 44) * s
    let unit: CGFloat = (family == .systemMedium ? 16 : 17) * s
    if let units = WidgetLogic.countdownUnits(until: opensAt, from: date) {
      HStack(alignment: .firstTextBaseline, spacing: 10 * s) {
        // The small widget only has room for the leading unit.
        ForEach(Array(units.prefix(family == .systemSmall ? 1 : 2).enumerated()), id: \.offset) { _, part in
          HStack(alignment: .firstTextBaseline, spacing: 4 * s) {
            Text("\(part.value)")
              .font(.system(size: number, weight: .heavy))
              .tracking(-0.04 * number)
              .widgetAccentable()
            Text(part.unit).font(.system(size: unit, weight: .semibold))
          }
        }
      }
      .lineLimit(1)
      .minimumScaleFactor(0.6)
    } else {
      Text(timerInterval: WidgetLogic.timerRange(capsule, until: opensAt), countsDown: true)
        .font(.system(size: number, weight: .heavy))
        .monospacedDigit()
        .lineLimit(1)
        .minimumScaleFactor(0.5)
        .widgetAccentable()
    }
  }

  private func cameraButton(_ capsule: WidgetCapsule, size: CGFloat) -> some View {
    Link(destination: CapsuleLink.camera(capsule.id)) {
      ZStack {
        Circle().fill(flat ? Color.white.opacity(0.25) : Color.white)
        CapsuleIcon(.camera, size: size * 0.45)
          .foregroundStyle(flat ? Color.white : WidgetMetrics.ink)
      }
      .frame(width: size, height: size)
    }
    .accessibilityLabel("Add a photo to \(capsule.title)")
  }

  private func rowList(_ s: CGFloat) -> some View {
    VStack(spacing: 0) {
      ForEach(Array(rows.enumerated()), id: \.element.id) { index, capsule in
        if index > 0 { Spacer(minLength: 4) }
        row(capsule, s)
      }
    }
    .padding(.vertical, 14 * s)
    .padding(.horizontal, 16 * s)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
  }

  private func row(_ capsule: WidgetCapsule, _ s: CGFloat) -> some View {
    let tile = 44 * s
    let opened = WidgetLogic.display(capsule, at: date) == .opened
    return Link(destination: CapsuleLink.capsule(capsule.id)) {
      HStack(spacing: 12 * s) {
        ZStack {
          if flat {
            Color.white.opacity(0.18)
          } else {
            CoverImage(
              file: capsule.coverFile, gradient: capsule.gradient,
              size: CGSize(width: tile, height: tile), scale: displayScale)
            if CoverImage.exists(capsule.coverFile) { Color.black.opacity(0.35) }
          }
          CapsuleIcon(opened ? .open : .lock, size: 16 * s)
        }
        .frame(width: tile, height: tile)
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        VStack(alignment: .leading, spacing: 2) {
          Text(capsule.title).font(.system(size: 15 * s, weight: .semibold))
          WidgetLineText(line: WidgetLogic.subtitle(capsule, at: date), capsule: capsule)
            .font(.system(size: 13 * s))
            .foregroundStyle(WidgetMetrics.dimmed)
        }
        .lineLimit(1)
        .frame(maxWidth: .infinity, alignment: .leading)
      }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(WidgetLogic.accessibilityText(capsule, at: date))
    .accessibilityAddTraits(.isLink)
  }
}

private struct WidgetLineText: View {
  let line: WidgetLine
  let capsule: WidgetCapsule

  var body: some View {
    switch line {
    case .text(let value):
      Text(value)
    case .opensTimer(let opensAt):
      Text("Opens in ")
        + Text(timerInterval: WidgetLogic.timerRange(capsule, until: opensAt), countsDown: true)
    }
  }
}

// MARK: - Lock screen

// Lock screen widgets are tinted by iOS: white and opacity only, no covers.

private struct RingWidgetContent: View {
  let capsule: WidgetCapsule?
  let date: Date

  var body: some View {
    GeometryReader { geo in
      let side = min(geo.size.width, geo.size.height)
      let s = side / 72
      ZStack {
        if let capsule {
          switch WidgetLogic.display(capsule, at: date) {
          case .countdown(let opensAt):
            ring(capsule, until: opensAt, side: side, s)
          case .opened:
            AccessoryWidgetBackground()
            CapsuleIcon(.open, size: 28 * s)
          case .together:
            AccessoryWidgetBackground()
            Image(systemName: "person.2.fill").font(.system(size: 24 * s))
          }
        } else {
          AccessoryWidgetBackground()
          CapsuleIcon(.logo, size: 28 * s)
        }
      }
      .frame(width: side, height: side)
      .clipShape(Circle())
      .frame(width: geo.size.width, height: geo.size.height)
    }
    .foregroundStyle(.white)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(
      capsule.map { WidgetLogic.accessibilityText($0, at: date) } ?? "Start a capsule")
  }

  @ViewBuilder
  private func ring(_ capsule: WidgetCapsule, until opensAt: Date, side: CGFloat, _ s: CGFloat) -> some View {
    let line = 6 * s
    Circle()
      .inset(by: line / 2)
      .stroke(Color.white.opacity(0.3), lineWidth: line)
    Circle()
      .inset(by: line / 2)
      .trim(from: 0, to: WidgetLogic.progress(capsule, at: date))
      .stroke(Color.white, style: StrokeStyle(lineWidth: line, lineCap: .round))
      .rotationEffect(.degrees(-90))
      .widgetAccentable()
    if let unit = WidgetLogic.ringUnit(until: opensAt, from: date) {
      VStack(spacing: -2 * s) {
        Text("\(unit.value)").font(.system(size: 24 * s, weight: .bold))
        Text(unit.unit).font(.system(size: 11 * s, weight: .semibold))
      }
      .lineLimit(1)
      .minimumScaleFactor(0.6)
      .frame(width: side - 4 * line)
    } else {
      Text(timerInterval: WidgetLogic.timerRange(capsule, until: opensAt), countsDown: true)
        .font(.system(size: 15 * s, weight: .bold))
        .monospacedDigit()
        .multilineTextAlignment(.center)
        .lineLimit(1)
        .minimumScaleFactor(0.5)
        .frame(width: side - 3 * line)
    }
  }
}

private struct RectangularWidgetContent: View {
  let capsule: WidgetCapsule?
  let date: Date

  var body: some View {
    VStack(alignment: .leading, spacing: 2) {
      if let capsule {
        let display = WidgetLogic.display(capsule, at: date)
        HStack(spacing: 4) {
          if display == .opened {
            CapsuleIcon(.open, size: 13)
          } else if display != .together {
            CapsuleIcon(.lock, size: 13)
          }
          Text(capsule.title).font(.system(size: 14, weight: .semibold))
        }
        .lineLimit(1)
        .widgetAccentable()
        WidgetLineText(line: WidgetLogic.subtitle(capsule, at: date), capsule: capsule)
          .font(.system(size: 14))
          .foregroundStyle(Color.white.opacity(0.75))
          .lineLimit(1)
          .minimumScaleFactor(0.8)
        if case .countdown = display {
          bar(WidgetLogic.progress(capsule, at: date))
        }
      } else {
        HStack(spacing: 4) {
          CapsuleIcon(.logo, size: 13)
          Text("Start a capsule").font(.system(size: 14, weight: .semibold))
        }
        .lineLimit(1)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    .foregroundStyle(.white)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(
      capsule.map { WidgetLogic.accessibilityText($0, at: date) } ?? "Start a capsule")
  }

  private func bar(_ progress: Double) -> some View {
    GeometryReader { geo in
      ZStack(alignment: .leading) {
        RoundedRectangle(cornerRadius: 2.5).fill(Color.white.opacity(0.3))
        RoundedRectangle(cornerRadius: 2.5)
          .fill(Color.white)
          .frame(width: geo.size.width * progress)
          .widgetAccentable()
      }
    }
    .frame(height: 5)
    .padding(.top, 2)
  }
}

// MARK: - Add a photo widget

struct AddPhotoWidgetView: View {
  let entry: CapsuleWidgetEntry
  var hosted = false

  private var target: WidgetCapsule? { WidgetLogic.addTarget(entry.capsules, at: entry.date) }
  private var hero: WidgetCapsule? { WidgetLogic.hero(entry.capsules, small: false, at: entry.date) }

  var body: some View {
    GeometryReader { geo in
      let side = min(geo.size.width, geo.size.height)
      ZStack {
        AccessoryWidgetBackground()
        CapsuleIcon(target == nil ? .logo : .camera, size: (target == nil ? 28 : 32) * side / 72)
          .widgetAccentable()
      }
      .frame(width: side, height: side)
      .clipShape(Circle())
      .frame(width: geo.size.width, height: geo.size.height)
    }
    .foregroundStyle(.white)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(label)
    .modifier(WidgetBackdrop(hosted: hosted, backdrop: Color.clear))
    .widgetURL(url)
  }

  private var url: URL {
    if let target { return CapsuleLink.camera(target.id) }
    return hero.map { CapsuleLink.capsule($0.id) } ?? CapsuleLink.create
  }

  private var label: String {
    if let target { return "Add a photo to \(target.title)" }
    return hero.map { "Open \($0.title)" } ?? "Start a capsule"
  }
}

import ActivityKit
import SwiftUI
import WidgetKit

// The views take a LiveActivityModel rather than the ActivityViewContext, so
// every state can be rendered from fixtures.

@available(iOS 16.2, *)
extension LiveActivityModel {
  init(
    attributes: CapsuleActivityAttributes,
    state: CapsuleActivityAttributes.ContentState,
    now: Date = Date()
  ) {
    self.init(
      capsuleId: attributes.capsuleId,
      title: attributes.title,
      accentHex: attributes.accentHex,
      windowStart: attributes.windowStart,
      deadline: state.deadline ?? attributes.deadline,
      gradient: attributes.gradient,
      photoCount: state.photoCount,
      memberCount: state.memberCount,
      coverFile: state.coverFile,
      openMode: state.openMode,
      opensAt: state.opensAt,
      canAdd: state.canAdd ?? true,
      now: now
    )
  }
}

private let ink = colorFromHex("#0A0A0A")
private let readyGreen = colorFromHex("#30D158")

private struct TimeLabel: View {
  let time: LiveActivityModel.TimeText

  var body: some View {
    switch time {
    case .words(let words):
      Text(words)
    case .timer(let range):
      Text(timerInterval: range, countsDown: true).monospacedDigit()
    }
  }
}

// MARK: - Lock screen

struct CapsuleLiveActivityView: View {
  let model: LiveActivityModel

  var body: some View {
    HStack(spacing: 0) {
      info
        .frame(maxWidth: model.action == nil ? .infinity : 250, alignment: .leading)
      if let action = model.action {
        Spacer(minLength: 8)
        button(action)
      }
    }
    .frame(height: 120)
    .padding(16)
    .background { backdrop }
    .widgetURL(CapsuleLink.capsule(model.capsuleId))
  }

  private var info: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: 6) {
        CapsuleIcon(.logo, size: 18)
        Text(model.title)
          .font(.system(size: 15, weight: .semibold))
          .tracking(-0.15)
          .lineLimit(1)
      }
      .frame(height: 18)
      Spacer(minLength: 0)
      TimeLabel(time: model.headline)
        .font(.system(size: 38, weight: .heavy))
        .tracking(-1.5)
        .lineLimit(1)
        .minimumScaleFactor(0.6)
        .multilineTextAlignment(.leading)
        .frame(height: 44)
      Text(model.line2())
        .font(.system(size: 14, weight: .medium))
        .tracking(-0.14)
        .foregroundStyle(.white.opacity(0.75))
        .lineLimit(1)
        .minimumScaleFactor(0.7)
      Spacer(minLength: 0)
      progress
    }
    .foregroundStyle(.white)
    .accessibilityElement(children: .combine)
  }

  private var progress: some View {
    Group {
      if model.bar == .running, let range = model.progressRange {
        // The system advances this with no updates from the app.
        ProgressView(timerInterval: range, countsDown: false) {
          EmptyView()
        } currentValueLabel: {
          EmptyView()
        }
        .progressViewStyle(.linear)
        .labelsHidden()
        .tint(.white)
        .background(Color.white.opacity(0.3))
      } else {
        Rectangle()
          .fill(
            model.bar == .ready
              ? readyGreen
              : Color.white.opacity(model.bar == .closed ? 1 : 0.3))
      }
    }
    .frame(height: 4)
    .clipShape(RoundedRectangle(cornerRadius: 2))
    .accessibilityHidden(true)
  }

  private func button(_ action: LiveActivityModel.Action) -> some View {
    let adds = action == .add
    return Link(destination: adds ? CapsuleLink.camera(model.capsuleId) : CapsuleLink.capsule(model.capsuleId)) {
      VStack(spacing: 6) {
        CapsuleIcon(adds ? .camera : .open, size: 27)
          .foregroundStyle(ink)
          .frame(width: 60, height: 60)
          .background(Color.white, in: Circle())
        Text(adds ? "Add" : "Open")
          .font(.system(size: 13, weight: .semibold))
          .tracking(-0.13)
          .foregroundStyle(.white)
      }
    }
    .accessibilityLabel(adds ? "Add a photo" : "Open capsule")
  }

  private var backdrop: some View {
    GeometryReader { geo in
      ZStack {
        // Scale 2: at 3 the card's image is past what ActivityKit will draw.
        CoverImage(
          file: model.coverFile, gradient: model.gradient, size: geo.size,
          cssAngle: 157.72, scale: 2)
        if CoverImage.exists(model.coverFile) {
          LinearGradient(
            stops: [
              .init(color: .black.opacity(0.82), location: 0),
              .init(color: .black.opacity(0.6), location: 0.55),
              .init(color: .black.opacity(0.5), location: 1),
            ],
            startPoint: .leading, endPoint: .trailing)
        } else {
          LinearGradient(
            colors: [.black.opacity(0.25), .black.opacity(0.05)],
            startPoint: .leading, endPoint: .trailing)
        }
      }
    }
    .accessibilityHidden(true)
  }
}

// MARK: - Dynamic Island

/// The cover inside a ring that fills as the deadline nears (compact, minimal).
struct IslandRingView: View {
  let model: LiveActivityModel
  var size: CGFloat = 26
  var coverSize: CGFloat = 18

  var body: some View {
    let accent = colorFromHex(model.accentHex)
    ZStack {
      if model.bar == .running, let range = model.progressRange {
        ProgressView(timerInterval: range, countsDown: false) {
          EmptyView()
        } currentValueLabel: {
          EmptyView()
        }
        .progressViewStyle(.circular)
        .labelsHidden()
        .tint(accent)
      } else {
        Circle()
          .strokeBorder(accent.opacity(model.bar == .running ? 0.3 : 1), lineWidth: 2.5)
      }
      CoverImage(
        file: model.coverFile, gradient: model.gradient,
        size: CGSize(width: coverSize, height: coverSize))
        .clipShape(Circle())
    }
    .frame(width: size, height: size)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("\(model.title), \(model.spokenTime)")
  }
}

struct IslandCompactTimeView: View {
  let model: LiveActivityModel

  var body: some View {
    text
      .font(.system(size: 14, weight: .semibold))
      .tracking(-0.14)
      .foregroundStyle(colorFromHex(model.accentHex))
      .lineLimit(1)
      .minimumScaleFactor(0.6)
  }

  // A timer text takes all the width it is offered, so it gets a cap; words
  // keep their own width.
  @ViewBuilder
  private var text: some View {
    if case .timer = model.islandTime {
      TimeLabel(time: model.islandTime)
        .multilineTextAlignment(.trailing)
        .frame(maxWidth: 58, alignment: .trailing)
    } else {
      TimeLabel(time: model.islandTime)
    }
  }
}

struct IslandTileView: View {
  let model: LiveActivityModel

  var body: some View {
    CoverImage(
      file: model.coverFile, gradient: model.gradient,
      size: CGSize(width: 52, height: 52))
      .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
  }
}

struct IslandTitleView: View {
  let model: LiveActivityModel

  var body: some View {
    VStack(alignment: .leading, spacing: 2) {
      Text(model.title)
        .font(.system(size: 15, weight: .bold))
        .foregroundStyle(.white)
      if !model.islandCounts.isEmpty {
        Text(model.islandCounts)
          .font(.system(size: 13))
          .foregroundStyle(.white.opacity(0.75))
      }
    }
    .tracking(-0.14)
    .lineLimit(1)
    .minimumScaleFactor(0.8)
    .accessibilityElement(children: .combine)
  }
}

struct IslandTimeView: View {
  let model: LiveActivityModel

  var body: some View {
    VStack(alignment: .trailing, spacing: 0) {
      TimeLabel(time: model.islandTime)
        .font(.system(size: 19, weight: .heavy))
        .tracking(-0.57)
        .foregroundStyle(colorFromHex(model.accentHex))
        .multilineTextAlignment(.trailing)
        .frame(height: 22)
      if let caption = model.islandCaption {
        Text(caption)
          .font(.system(size: 12, weight: .medium))
          .tracking(-0.12)
          .foregroundStyle(.white.opacity(0.75))
      }
    }
    .lineLimit(1)
    .minimumScaleFactor(0.6)
    .frame(maxWidth: 80, alignment: .trailing)
    .accessibilityElement(children: .combine)
  }
}

struct IslandButtonView: View {
  let model: LiveActivityModel

  private var content: (icon: CapsuleIcon.Kind, words: String, spoken: String, url: URL) {
    switch model.action {
    case .add:
      return (.camera, "Add photos", "Add a photo", CapsuleLink.camera(model.capsuleId))
    case .open:
      return (.open, "Open", "Open capsule", CapsuleLink.capsule(model.capsuleId))
    case nil:
      return (.logo, "View capsule", "Open capsule", CapsuleLink.capsule(model.capsuleId))
    }
  }

  var body: some View {
    let content = content
    Link(destination: content.url) {
      HStack(spacing: 8) {
        CapsuleIcon(content.icon, size: 18)
        Text(content.words)
          .font(.system(size: 16, weight: .semibold))
          .tracking(-0.16)
      }
      .foregroundStyle(ink)
      .frame(maxWidth: .infinity)
      .frame(height: 44)
      .background(Color.white, in: Capsule())
    }
    .accessibilityLabel(content.spoken)
  }
}

// MARK: - Widget

@available(iOS 16.2, *)
struct CapsuleLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: CapsuleActivityAttributes.self) { context in
      CapsuleLiveActivityView(model: LiveActivityModel(attributes: context.attributes, state: context.state))
        .activityBackgroundTint(ink)
        .activitySystemActionForegroundColor(.white)
    } dynamicIsland: { context in
      let model = LiveActivityModel(attributes: context.attributes, state: context.state)
      return DynamicIsland {
        // The title sits in the centre region, under the camera: nothing can be
        // drawn behind it, and a full-width row below it would not fit 160 pt.
        DynamicIslandExpandedRegion(.leading) {
          IslandTileView(model: model)
            .padding(.leading, 4)
        }
        DynamicIslandExpandedRegion(.center) {
          IslandTitleView(model: model)
            .frame(maxWidth: .infinity, minHeight: 36, alignment: .leading)
        }
        DynamicIslandExpandedRegion(.trailing) {
          IslandTimeView(model: model)
            .frame(height: 52)
            .padding(.trailing, 4)
        }
        DynamicIslandExpandedRegion(.bottom) {
          IslandButtonView(model: model)
            .padding(.horizontal, 4)
            .padding(.top, 4)
        }
      } compactLeading: {
        IslandRingView(model: model)
      } compactTrailing: {
        IslandCompactTimeView(model: model)
      } minimal: {
        IslandRingView(model: model, size: 27, coverSize: 19)
      }
      .keylineTint(colorFromHex(model.accentHex))
      .widgetURL(CapsuleLink.capsule(model.capsuleId))
    }
  }
}

@main
struct CapsuleLiveActivityBundle: WidgetBundle {
  var body: some Widget {
    CapsuleLiveActivity()
    CapsuleCountdownWidget()
    CapsuleAddPhotoWidget()
  }
}

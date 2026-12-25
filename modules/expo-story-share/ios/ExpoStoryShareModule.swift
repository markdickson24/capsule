import ExpoModulesCore
import MessageUI
import UIKit

// Instagram: https://developers.facebook.com/docs/instagram-platform/sharing-to-stories/
// Snapchat: Creative Kit Lite, https://github.com/Snapchat/creative-kit (CKLite.swift)
// Every function runs on the main queue: they all touch UIKit.
public final class ExpoStoryShareModule: Module {
  private var messageDelegate: MessageDelegate?

  public func definition() -> ModuleDefinition {
    Name("ExpoStoryShare")

    AsyncFunction("canOpen") { (app: StoryApp) -> Bool in
      let probe = app == .instagram ? "instagram-stories://share" : "snapchat://creativekit/preview/1"
      guard let url = URL(string: probe) else { return false }
      return UIApplication.shared.canOpenURL(url)
    }
    .runOnQueue(.main)

    AsyncFunction("shareToInstagram") { (fileUri: URL, kind: StoryKind, appId: String, promise: Promise) in
      let data = try readFile(fileUri)
      var item: [String: Any] = [:]
      switch kind {
      case .card:
        item["com.instagram.sharedSticker.backgroundImage"] = data
      case .sticker:
        item["com.instagram.sharedSticker.stickerImage"] = data
        item["com.instagram.sharedSticker.backgroundTopColor"] = "#FC6A5B"
        item["com.instagram.sharedSticker.backgroundBottomColor"] = "#FC6A5B"
      }

      var components = URLComponents(string: "instagram-stories://share")
      components?.queryItems = [URLQueryItem(name: "source_application", value: appId)]
      guard let url = components?.url else {
        promise.resolve(false)
        return
      }

      setPasteboard(item)
      UIApplication.shared.open(url, options: [:]) { promise.resolve($0) }
    }
    .runOnQueue(.main)

    AsyncFunction("shareToSnapchat") { (fileUri: URL, kind: StoryKind, clientId: String, appName: String, promise: Promise) in
      let data = try readFile(fileUri)
      var item: [String: Any] = ["com.snapchat.creativekit.clientID": clientId]
      let destination: String
      switch kind {
      case .card:
        destination = "snapchat://creativekit/preview/1"
        item["com.snapchat.creativekit.backgroundImage"] = data
      case .sticker:
        destination = "snapchat://creativekit/camera/1"
        guard let image = UIImage(data: data) else {
          throw UnreadableFileException(fileUri.lastPathComponent)
        }
        item["com.snapchat.creativekit.stickerImage"] = try fitSticker(data, image)
        item["com.snapchat.creativekit.payloadMetadata"] = stickerMetadata(image.size)
      }

      guard var components = URLComponents(string: destination) else {
        promise.resolve(false)
        return
      }

      setPasteboard(item)
      // checkcount lets Snapchat verify the pasteboard wasn't changed in between.
      components.queryItems = [
        URLQueryItem(name: "checkcount", value: String(UIPasteboard.general.changeCount)),
        URLQueryItem(name: "clientId", value: clientId),
        URLQueryItem(name: "appDisplayName", value: appName)
      ]
      guard let url = components.url else {
        promise.resolve(false)
        return
      }
      UIApplication.shared.open(url, options: [:]) { promise.resolve($0) }
    }
    .runOnQueue(.main)

    AsyncFunction("canMessage") { () -> Bool in
      return MFMessageComposeViewController.canSendText() && MFMessageComposeViewController.canSendAttachments()
    }
    .runOnQueue(.main)

    AsyncFunction("composeMessage") { (fileUri: URL, promise: Promise) in
      _ = try readFile(fileUri)
      guard MFMessageComposeViewController.canSendText(), MFMessageComposeViewController.canSendAttachments() else {
        promise.resolve("failed")
        return
      }
      // Walks to the topmost presented controller, so it works over a React Native Modal.
      guard let presenter = self.appContext?.utilities?.currentViewController() else {
        throw NoViewControllerException()
      }

      let composer = MFMessageComposeViewController()
      guard composer.addAttachmentURL(fileUri, withAlternateFilename: nil) else {
        promise.resolve("failed")
        return
      }
      let delegate = MessageDelegate { [weak self] result in
        self?.messageDelegate = nil
        promise.resolve(result)
      }
      // messageComposeDelegate is weak; hold it until the composer is dismissed.
      self.messageDelegate = delegate
      composer.messageComposeDelegate = delegate
      presenter.present(composer, animated: true)
    }
    .runOnQueue(.main)
  }
}

enum StoryApp: String, Enumerable {
  case instagram
  case snapchat
}

enum StoryKind: String, Enumerable {
  case card
  case sticker
}

private final class MessageDelegate: NSObject, MFMessageComposeViewControllerDelegate {
  private let finish: (String) -> Void

  init(finish: @escaping (String) -> Void) {
    self.finish = finish
  }

  func messageComposeViewController(_ controller: MFMessageComposeViewController, didFinishWith result: MessageComposeResult) {
    let outcome: String
    switch result {
    case .sent: outcome = "sent"
    case .cancelled: outcome = "cancelled"
    default: outcome = "failed"
    }
    controller.dismiss(animated: true) { [finish] in finish(outcome) }
  }
}

private func readFile(_ url: URL) throws -> Data {
  guard url.isFileURL, let data = try? Data(contentsOf: url), !data.isEmpty else {
    throw UnreadableFileException(url.lastPathComponent)
  }
  return data
}

// Expires in 5 minutes, as both official samples do.
private func setPasteboard(_ item: [String: Any]) {
  UIPasteboard.general.setItems([item], options: [.expirationDate: Date().addingTimeInterval(5 * 60)])
}

// Snapchat rejects stickers over 1 MB. PNG keeps the transparency.
private func fitSticker(_ data: Data, _ image: UIImage) throws -> Data {
  let limit = 1_000_000
  var output = data
  var factor: CGFloat = 1
  let pixels = CGSize(width: image.size.width * image.scale, height: image.size.height * image.scale)
  let format = UIGraphicsImageRendererFormat()
  format.scale = 1
  format.opaque = false
  format.preferredRange = .standard
  while output.count > limit {
    factor *= 0.85
    let size = CGSize(width: floor(pixels.width * factor), height: floor(pixels.height * factor))
    guard size.width >= 1, size.height >= 1 else { throw StickerTooLargeException() }
    output = UIGraphicsImageRenderer(size: size, format: format).pngData { _ in
      image.draw(in: CGRect(origin: .zero, size: size))
    }
  }
  return output
}

// Centered and upright, about 250 on the longer side, same aspect ratio.
private func stickerMetadata(_ size: CGSize) -> [String: Any] {
  let ratio = 250 / max(size.width, size.height, 1)
  let metadata: [String: Any] = [
    "posX": Float(0.5),
    "posY": Float(0.5),
    "rotation": Float(0),
    "widthDp": Int((size.width * ratio).rounded()),
    "heightDp": Int((size.height * ratio).rounded())
  ]
  return ["stickerMetadata": metadata]
}

final class UnreadableFileException: GenericException<String> {
  override var reason: String {
    "Couldn't read the image to share: \(param)"
  }
}

final class StickerTooLargeException: Exception {
  override var reason: String {
    "Couldn't shrink the sticker under Snapchat's 1 MB limit"
  }
}

final class NoViewControllerException: Exception {
  override var reason: String {
    "No view controller to present Messages from"
  }
}

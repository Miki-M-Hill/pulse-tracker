import WebKit
import UserNotifications
import UIKit

/// JS ⇄ native bridge. The page calls
///   window.webkit.messageHandlers.pulse.postMessage({ cmd, ...args })
/// and receives a Promise of the reply. Native → page events are dispatched as
/// `pulse-native` CustomEvents on window.
final class Bridge: NSObject, WKScriptMessageHandlerWithReply {
    static let shared = Bridge()
    weak var webView: WKWebView?

    private override init() {
        super.init()
        ZoneMonitor.shared.onEvent = { [weak self] ev in self?.emit(["kind": "fence", "event": ev]) }
    }

    func emit(_ payload: [String: Any]) {
        guard let web = webView,
              let data = try? JSONSerialization.data(withJSONObject: payload),
              let json = String(data: data, encoding: .utf8) else { return }
        DispatchQueue.main.async {
            web.evaluateJavaScript("window.dispatchEvent(new CustomEvent('pulse-native', { detail: \(json) }))")
        }
    }

    @MainActor
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) async -> (Any?, String?) {
        guard let body = message.body as? [String: Any], let cmd = body["cmd"] as? String else { return (nil, "bad message") }
        switch cmd {
        case "status":
            return (await status(), nil)

        case "requestMotion":
            _ = await MotionHistory.shared.requestAccess()
            return (await status(), nil)

        case "motionHistory":
            guard let from = body["from"] as? Double, let to = body["to"] as? Double else { return (nil, "missing range") }
            let h = await MotionHistory.shared.history(from: Date(timeIntervalSince1970: from / 1000), to: Date(timeIntervalSince1970: to / 1000))
            return (h, nil)

        case "startLive":
            MotionHistory.shared.startLive { [weak self] a in self?.emit(["kind": "activity", "activity": a]) }
            return (true, nil)

        case "stopLive":
            MotionHistory.shared.stopLive()
            return (true, nil)

        case "setFence":
            if let f = body["fence"] as? [String: Any], let lat = f["lat"] as? Double, let lng = f["lng"] as? Double,
               let radius = f["radius"] as? Double {
                ZoneMonitor.shared.setFence(lat: lat, lng: lng, radius: radius, name: f["name"] as? String ?? "")
            } else {
                ZoneMonitor.shared.clearFence()
            }
            return (await status(), nil)

        case "fenceEvents":
            let since = body["since"] as? Double ?? 0
            let list = ZoneMonitor.shared.events.filter { ($0["t"] as? Double ?? 0) > since }
            return (list, nil)

        case "currentLocation":
            guard let loc = await ZoneMonitor.shared.currentLocation() else { return (nil, "Location unavailable") }
            return (["lat": loc.coordinate.latitude, "lng": loc.coordinate.longitude, "acc": loc.horizontalAccuracy, "t": loc.timestamp.timeIntervalSince1970 * 1000], nil)

        case "requestNotifications":
            let ok = (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge])) ?? false
            return (ok, nil)

        case "openSettings":
            if let url = URL(string: UIApplication.openSettingsURLString) { await UIApplication.shared.open(url) }
            return (true, nil)

        default:
            return (nil, "unknown command \(cmd)")
        }
    }

    @MainActor
    private func status() async -> [String: Any] {
        let notif = await UNUserNotificationCenter.current().notificationSettings()
        let n: String = switch notif.authorizationStatus {
        case .authorized, .provisional, .ephemeral: "granted"
        case .denied: "denied"
        default: "prompt"
        }
        return [
            "motionAvailable": MotionHistory.shared.available,
            "motion": MotionHistory.authString(),
            "location": ZoneMonitor.shared.authorization,
            "notifications": n,
            "fence": ZoneMonitor.shared.fence.map { $0 as Any } ?? NSNull(),
        ]
    }
}

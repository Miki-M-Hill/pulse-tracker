import CoreLocation
import UserNotifications

/// Background geofence using iOS region monitoring. iOS watches the region at the OS level
/// (cell/Wi‑Fi assisted, very low power) and wakes the app on each crossing, even if it
/// was closed. Crossings are stored here and pulled by the web layer on next open.
final class ZoneMonitor: NSObject, CLLocationManagerDelegate {
    static let shared = ZoneMonitor()
    private let manager = CLLocationManager()
    private let regionId = "pulse.zone"
    private let defaults = UserDefaults.standard
    private var locationWaiters: [CheckedContinuation<CLLocation?, Never>] = []
    var onEvent: (([String: Any]) -> Void)?

    private override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
    }

    func activate() { _ = manager } // forces init at launch

    // MARK: stored state

    var fence: [String: Any]? { defaults.dictionary(forKey: "fence") }

    var events: [[String: Any]] { (defaults.array(forKey: "fenceEvents") as? [[String: Any]]) ?? [] }

    private func append(_ ev: [String: Any]) {
        var list = events
        list.append(ev)
        if list.count > 3000 { list.removeFirst(list.count - 3000) }
        defaults.set(list, forKey: "fenceEvents")
        onEvent?(ev)
    }

    static func authString(_ s: CLAuthorizationStatus) -> String {
        switch s {
        case .authorizedAlways: return "always"
        case .authorizedWhenInUse: return "whenInUse"
        case .denied: return "denied"
        case .restricted: return "restricted"
        case .notDetermined: return "prompt"
        @unknown default: return "prompt"
        }
    }

    var authorization: String { Self.authString(manager.authorizationStatus) }

    // MARK: fence

    func setFence(lat: Double, lng: Double, radius: Double, name: String) {
        stopMonitoring()
        defaults.set(["lat": lat, "lng": lng, "radius": radius, "name": name], forKey: "fence")
        defaults.removeObject(forKey: "fenceInside")
        manager.requestAlwaysAuthorization()
        startMonitoringIfPossible()
    }

    func clearFence() {
        stopMonitoring()
        defaults.removeObject(forKey: "fence")
        defaults.removeObject(forKey: "fenceInside")
    }

    private func stopMonitoring() {
        for r in manager.monitoredRegions where r.identifier == regionId { manager.stopMonitoring(for: r) }
    }

    private func startMonitoringIfPossible() {
        guard let f = fence, CLLocationManager.isMonitoringAvailable(for: CLCircularRegion.self),
              let lat = f["lat"] as? Double, let lng = f["lng"] as? Double, let radius = f["radius"] as? Double else { return }
        let r = CLCircularRegion(center: .init(latitude: lat, longitude: lng),
                                 radius: min(radius, manager.maximumRegionMonitoringDistance), identifier: regionId)
        r.notifyOnEntry = true
        r.notifyOnExit = true
        manager.startMonitoring(for: r)
        manager.requestState(for: r)
    }

    // MARK: one-shot location (for the zone map)

    func currentLocation() async -> CLLocation? {
        if manager.authorizationStatus == .notDetermined {
            manager.requestWhenInUseAuthorization()
            // Wait (up to 2 min) for the person to answer the prompt before asking for a fix.
            for _ in 0..<240 where manager.authorizationStatus == .notDetermined {
                try? await Task.sleep(nanoseconds: 500_000_000)
            }
        }
        guard manager.authorizationStatus != .denied, manager.authorizationStatus != .restricted else { return nil }
        return await withCheckedContinuation { cont in
            locationWaiters.append(cont)
            manager.requestLocation()
        }
    }

    // MARK: CLLocationManagerDelegate

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        if fence != nil, manager.monitoredRegions.first(where: { $0.identifier == regionId }) == nil { startMonitoringIfPossible() }
        onEvent?(["kind": "auth", "location": authorization])
    }

    func locationManager(_ manager: CLLocationManager, didDetermineState state: CLRegionState, for region: CLRegion) {
        guard region.identifier == regionId, state != .unknown else { return }
        let inside = state == .inside
        let known = defaults.object(forKey: "fenceInside") as? Bool
        defaults.set(inside, forKey: "fenceInside")
        if known == nil {
            append(["t": Date().timeIntervalSince1970 * 1000, "type": "state", "inside": inside])
        } else if known != inside {
            record(inside ? "enter" : "exit")
        }
    }

    func locationManager(_ manager: CLLocationManager, didEnterRegion region: CLRegion) {
        guard region.identifier == regionId else { return }
        if defaults.object(forKey: "fenceInside") as? Bool == true { return }
        defaults.set(true, forKey: "fenceInside")
        record("enter")
    }

    func locationManager(_ manager: CLLocationManager, didExitRegion region: CLRegion) {
        guard region.identifier == regionId else { return }
        if defaults.object(forKey: "fenceInside") as? Bool == false { return }
        defaults.set(false, forKey: "fenceInside")
        record("exit")
    }

    private func record(_ type: String) {
        append(["t": Date().timeIntervalSince1970 * 1000, "type": type])
        notify(type)
    }

    private func notify(_ type: String) {
        let content = UNMutableNotificationContent()
        let name = (fence?["name"] as? String) ?? "האזור"
        content.title = type == "exit" ? "יצאת מ\(name)" : "חזרת ל\(name)"
        content.body = type == "exit" ? "פולס סופר את הזמן שלך מחוץ לאזור." : "פולס רשם את החזרה שלך."
        content.sound = .default
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil))
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        let waiters = locationWaiters
        locationWaiters.removeAll()
        waiters.forEach { $0.resume(returning: locations.last) }
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        let waiters = locationWaiters
        locationWaiters.removeAll()
        waiters.forEach { $0.resume(returning: nil) }
    }

    func locationManager(_ manager: CLLocationManager, monitoringDidFailFor region: CLRegion?, withError error: Error) {
        onEvent?(["kind": "error", "message": error.localizedDescription])
    }
}

import CoreMotion

/// Reads the activity and step history that iOS records continuously on the motion
/// coprocessor — available for the past 7 days, whether or not Pulse was running.
final class MotionHistory {
    static let shared = MotionHistory()
    private let activity = CMMotionActivityManager()
    private let pedometer = CMPedometer()
    private let queue = OperationQueue()
    private var liveHandler: (([String: Any]) -> Void)?

    static func authString() -> String {
        switch CMMotionActivityManager.authorizationStatus() {
        case .authorized: return "granted"
        case .denied: return "denied"
        case .restricted: return "restricted"
        case .notDetermined: return "prompt"
        @unknown default: return "prompt"
        }
    }

    var available: Bool { CMMotionActivityManager.isActivityAvailable() }

    /// Triggers the system permission prompt (the first query asks for access).
    func requestAccess() async -> String {
        guard available else { return "unavailable" }
        let now = Date()
        _ = try? await activities(from: now.addingTimeInterval(-60), to: now)
        // The query returns before the person answers the prompt; wait (up to 2 min) for the answer.
        for _ in 0..<240 where CMMotionActivityManager.authorizationStatus() == .notDetermined {
            try? await Task.sleep(nanoseconds: 500_000_000)
        }
        return Self.authString()
    }

    static func typeOf(_ a: CMMotionActivity) -> String {
        if a.running { return "running" }
        if a.cycling { return "cycling" }
        if a.walking { return "walking" }
        if a.automotive { return "automotive" }
        if a.stationary { return "stationary" }
        return "unknown"
    }

    func activities(from: Date, to: Date) async throws -> [[String: Any]] {
        try await withCheckedThrowingContinuation { cont in
            activity.queryActivityStarting(from: from, to: to, to: queue) { list, error in
                if let error { cont.resume(throwing: error); return }
                let out = (list ?? []).map { a -> [String: Any] in
                    ["t": a.startDate.timeIntervalSince1970 * 1000, "type": Self.typeOf(a), "conf": a.confidence.rawValue]
                }
                cont.resume(returning: out)
            }
        }
    }

    private func steps(from: Date, to: Date) async -> Int {
        await withCheckedContinuation { cont in
            pedometer.queryPedometerData(from: from, to: to) { data, _ in
                cont.resume(returning: data?.numberOfSteps.intValue ?? 0)
            }
        }
    }

    /// Step counts in fixed buckets (default 10 minutes) across [from, to).
    func stepBuckets(from: Date, to: Date, bucket: TimeInterval = 600) async -> [[String: Any]] {
        guard CMPedometer.isStepCountingAvailable() else { return [] }
        var out: [[String: Any]] = []
        var t = from
        while t < to {
            let end = min(to, t.addingTimeInterval(bucket))
            let n = await steps(from: t, to: end)
            out.append(["start": t.timeIntervalSince1970 * 1000, "end": end.timeIntervalSince1970 * 1000, "steps": n])
            t = end
        }
        return out
    }

    func history(from: Date, to: Date) async -> [String: Any] {
        let acts = (try? await activities(from: from, to: to)) ?? []
        let buckets = await stepBuckets(from: from, to: to)
        return ["activities": acts, "steps": buckets, "auth": Self.authString()]
    }

    func startLive(_ handler: @escaping ([String: Any]) -> Void) {
        guard available else { return }
        liveHandler = handler
        activity.startActivityUpdates(to: .main) { [weak self] a in
            guard let a else { return }
            self?.liveHandler?(["t": a.startDate.timeIntervalSince1970 * 1000, "type": Self.typeOf(a), "conf": a.confidence.rawValue])
        }
    }

    func stopLive() {
        activity.stopActivityUpdates()
        liveHandler = nil
    }
}

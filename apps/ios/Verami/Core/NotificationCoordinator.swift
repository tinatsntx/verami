import SwiftUI
import UserNotifications
import Observation

@MainActor @Observable final class NotificationCoordinator {
    static let shared = NotificationCoordinator()
    var token: String?
    var authorization: UNAuthorizationStatus = .notDetermined
    var revision = 0
    var openedMatchID: String?
    var error: String?
    func refresh() async {
        authorization = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
        if authorization == .authorized || authorization == .provisional { UIApplication.shared.registerForRemoteNotifications() }
    }
    func request() async throws -> Bool {
        let granted = try await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge])
        await refresh(); return granted
    }
    func clear() { openedMatchID = nil; UNUserNotificationCenter.current().removeAllDeliveredNotifications(); UIApplication.shared.applicationIconBadgeNumber = 0 }
}

final class NotificationDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        UNUserNotificationCenter.current().delegate = self; return true
    }
    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        NotificationCoordinator.shared.token = deviceToken.map { String(format: "%02x", $0) }.joined()
    }
    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCoordinator.shared.error = "Notifications couldn’t connect on this device. Your conversations are still available in the app."
    }
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        Task { @MainActor in NotificationCoordinator.shared.revision += 1 }
        completionHandler([]) // Foreground UI refreshes without showing conversation content on screen.
    }
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler completionHandler: @escaping () -> Void) {
        let matchID = response.notification.request.content.userInfo["matchId"] as? String
        Task { @MainActor in
            if let matchID, UUID(uuidString: matchID) != nil { NotificationCoordinator.shared.openedMatchID = matchID }
            NotificationCoordinator.shared.revision += 1
        }
        completionHandler()
    }
}

struct NotificationPreferences: Codable, Equatable, Sendable {
    var enabled = false
    var messages = true
    var introductions = true
    var plans = true
}

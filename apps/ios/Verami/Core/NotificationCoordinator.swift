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

struct NotificationPreferences: Codable, Sendable {
    var enabled = false
    var messages = true
    var introductions = true
    var plans = true
}
struct NotificationsView: View {
    @Environment(AppStore.self) private var store
    @State private var preferences = NotificationPreferences()
    @State private var busy = false
    @State private var error: String?
    private var coordinator: NotificationCoordinator { .shared }
    var body: some View {
        Form {
            Section {
                Image(systemName: "bell.badge").font(.largeTitle).foregroundStyle(Palette.primary)
                Text("A little nudge, when it matters.").font(.title2)
                Text("Know when an introduction, a reply, or a date update is ready. Notification previews keep names and message content private.").foregroundStyle(Palette.secondary)
            }
            Section("Your updates") {
                Toggle("Allow Verami notifications", isOn: $preferences.enabled)
                Toggle("Messages", isOn: $preferences.messages)
                Toggle("Introductions", isOn: $preferences.introductions)
                Toggle("Date plans", isOn: $preferences.plans)
            }.disabled(busy || (!store.isPreview && store.configuration?.pushEnabled != true))
            if coordinator.authorization == .denied {
                Section { Text("Notifications are turned off in iPhone Settings. You can still use every conversation here."); Link("Open iPhone Settings", destination: URL(string: UIApplication.openSettingsURLString)!) }
            }
            if !store.isPreview && store.configuration?.pushEnabled != true { Section { Text("Push notifications will be available when this release is enabled. Your conversations update while the app is open.") } }
            if let error = error ?? coordinator.error { Section { ErrorNotice(message: error) } }
            Section { PrimaryButton(title: "Save preferences", loading: busy) { Task { await save() } }.disabled(!store.isPreview && store.configuration?.pushEnabled != true) }
        }.scrollContentBackground(.hidden).screen().navigationTitle("Notifications")
            .task {
                guard !store.isPreview else { return }
                await coordinator.refresh()
                do { preferences = try await store.api.request("/v1/mobile/notifications") } catch { self.error = error.localizedDescription }
            }
    }
    private func save() async {
        guard !store.isPreview else { return }
        busy = true; error = nil; defer { busy = false }
        do {
            if preferences.enabled { let granted = try await coordinator.request(); if !granted { preferences.enabled = false } }
            preferences = try await store.api.request("/v1/mobile/notifications", method: "PUT", body: APIClient.json(preferences))
            await store.registerNotificationDevice()
        } catch { self.error = error.localizedDescription }
    }
}

import SwiftUI

@main
struct VeramiApp: App {
    @UIApplicationDelegateAdaptor(NotificationDelegate.self) private var notifications
    var body: some Scene {
        WindowGroup { RootView() }
    }
}

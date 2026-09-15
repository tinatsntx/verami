import SwiftUI

struct RootView: View {
    @State private var store = AppStore()
    @Environment(\.scenePhase) private var scenePhase
    var body: some View {
        VStack(spacing: 0) {
            if AppEnvironment.current.isStaging {
                Label("Verami Staging · test accounts only", systemImage: "wrench.and.screwdriver")
                    .font(.caption).frame(maxWidth: .infinity).padding(8).background(Palette.softSurface)
                    .accessibilityIdentifier("stagingBanner")
            }
            if store.phase == .welcome { WelcomeView() } else { MemberShell() }
        }
        .environment(store).tint(Palette.interactive)
        .preferredColorScheme(testColorScheme)
        .task { await store.restore() }
        .task(id: "\(scenePhase)-\(store.phase)-\(store.isPreview)") {
            if scenePhase == .active { await store.runForegroundUpdates() }
        }
        .onChange(of: NotificationCoordinator.shared.token) { _, _ in Task { await store.registerNotificationDevice() } }
        .onChange(of: NotificationCoordinator.shared.revision) { _, _ in
            if store.phase == .member { if NotificationCoordinator.shared.openedMatchID != nil { store.tab = .connections }; store.liveRevision += 1; Task { await store.loadConnections(); await store.refresh() } }
        }
        .overlay {
            if scenePhase != .active {
                ZStack { Palette.canvas.ignoresSafeArea(); VeramiWordmark(size: 56).foregroundStyle(Palette.ink) }.accessibilityHidden(true)
            }
        }
    }
}

extension RootView {
    private var testColorScheme: ColorScheme? {
        #if DEBUG
        ProcessInfo.processInfo.arguments.contains("--test-dark") ? .dark : nil
        #else
        nil
        #endif
    }
}

struct MemberShell: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(AppStore.self) private var store
    var body: some View {
        @Bindable var store = store
        VStack(spacing: 0) {
            if store.isPreview { previewBanner }
        TabView(selection: $store.tab) {
            NavigationStack { TodayView() }.tabItem { Label("Today", systemImage: "sun.max") }.tag(AppStore.Tab.today)
            NavigationStack { ConnectionsView() }.tabItem { Label("Connections", systemImage: "bubble.left.and.bubble.right") }.tag(AppStore.Tab.connections)
                .badge(store.dashboard?.counts.unreadMessages ?? 0)
            NavigationStack { ConversationView(destination: .vera) }.tabItem { Label("Vera", systemImage: "sparkle") }.tag(AppStore.Tab.vera)
            NavigationStack { YouView() }.tabItem { Label("You", systemImage: "person.crop.circle") }.tag(AppStore.Tab.you)
        }.tint(Palette.interactive)
        }
    }
    private var previewBanner: some View {
        HStack {
            Label(typeSize.isAccessibilitySize ? "Preview" : "Preview · fictional people & photos", systemImage: "eye").font(.caption2)
            Spacer(minLength: 8)
            Button("Exit") { Task { await store.signOut() } }.font(.caption.weight(.semibold)).frame(minHeight: 44).accessibilityIdentifier("exitPreview")
        }.padding(.horizontal, 20).foregroundStyle(Palette.ink).background(Palette.softSurface)
    }
}

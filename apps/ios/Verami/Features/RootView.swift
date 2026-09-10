import SwiftUI

struct RootView: View {
    @State private var store = AppStore()
    @Environment(\.scenePhase) private var scenePhase
    var body: some View {
        Group {
            if store.phase == .welcome { WelcomeView() } else { MemberShell() }
        }
        .environment(store).tint(Palette.ink)
        .preferredColorScheme(testColorScheme)
        .task { await store.restore() }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active && store.phase == .member { Task { await store.refresh() } }
        }
        .overlay {
            if scenePhase != .active {
                ZStack { Palette.canvas.ignoresSafeArea(); VStack(spacing: 12) { VeramiMark(size: 62); Text("verami").font(.system(.largeTitle, design: .serif)) }.foregroundStyle(Palette.ink) }.accessibilityHidden(true)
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
        }.tint(Palette.ink)
        }
    }
    private var previewBanner: some View {
        HStack {
            Label(typeSize.isAccessibilitySize ? "Preview" : "Preview · sample people & conversations", systemImage: "eye").font(.caption2)
            Spacer(minLength: 8)
            Button("Exit") { Task { await store.signOut() } }.font(.caption.weight(.semibold)).frame(minHeight: 44).accessibilityIdentifier("exitPreview")
        }.padding(.horizontal, 20).foregroundStyle(Palette.ink).background(Palette.sage)
    }
}

import SwiftUI

struct ConnectionsView: View {
    @Environment(AppStore.self) private var store
    @State private var search = ""
    @State private var notifiedConnection: Connection?
    private var filtered: [Connection] { store.connections.filter { search.isEmpty || $0.partnerName.localizedCaseInsensitiveContains(search) } }
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                SettingsIntro(icon: "bubble.left.and.bubble.right", title: "People worth making time for.", detail: "A hello, a shared curiosity, a plan to meet. Pick up wherever you left off.")
                if let error = store.connectionsError { ErrorNotice(message: error) { Task { await store.loadConnections(search: search) } } }
                if store.connectionsLoading && filtered.isEmpty { ProgressView("Finding your connections…") }
                if filtered.isEmpty && !store.connectionsLoading {
                    EmptyState(icon: "bubble.left.and.bubble.right", title: search.isEmpty ? "Your next hello is ahead." : "No connections found", detail: search.isEmpty ? "Thoughtful introductions will appear here when they’re ready." : "Try another name.")
                } else {
                    Eyebrow(text: "\(filtered.count) \(filtered.count == 1 ? "connection" : "connections")")
                    ForEach(filtered) { connection in
                        NavigationLink(value: connection) {
                            HStack(alignment: .top, spacing: 15) {
                                Group {
                                    if let photo = connection.photos?.first { MemberPhoto(path: photo, label: "\(connection.partnerName)’s profile photo").frame(width: 72, height: 86).clipShape(RoundedRectangle(cornerRadius: 18)) }
                                    else { Avatar(name: connection.partnerName, size: 58) }
                                }
                                VStack(alignment: .leading, spacing: 7) {
                                    HStack { Text(connection.partnerName).font(.title3.weight(.semibold)); Spacer(); if connection.unread { Image(systemName: "circle.fill").font(.system(size: 8)).foregroundStyle(Palette.interactive).accessibilityLabel("Unread messages") } }
                                    Text(connection.lastMessage?.text ?? connection.warmIntro?.headline ?? "A new introduction, just for you.").font(.subheadline).foregroundStyle(Palette.secondary).lineLimit(2).multilineTextAlignment(.leading)
                                    Label(connection.introWindowClosed ? "Conversation closed" : connection.lastMessage == nil ? "New introduction" : connection.unread ? "Your turn to reply" : "Your conversation", systemImage: connection.lastMessage == nil ? "sparkle" : "bubble.left").font(.caption.weight(.medium)).foregroundStyle(Palette.interactive)
                                }
                            }.padding(20).card()
                        }.buttonStyle(.plain).accessibilityIdentifier("connection-\(connection.id)")
                    }
                }
                if !filtered.isEmpty && (store.isPreview || store.configuration?.pushEnabled == true) {
                    NavigationLink { NotificationsView() } label: { Label("Know when they reply", systemImage: "bell").frame(maxWidth: .infinity, minHeight: 48) }
                }
                if store.connectionsCursor != nil {
                    Button { Task { await store.loadConnections(search: search, more: true) } } label: { if store.connectionsLoading { ProgressView() } else { Text("More connections") } }.frame(maxWidth: .infinity, minHeight: 48).disabled(store.connectionsLoading)
                }
            }.padding(24)
        }.screen().navigationTitle("Connections").navigationBarTitleDisplayMode(.inline)
            .task(id: search) { do { if !search.isEmpty { try await Task.sleep(for: .milliseconds(300)) }; await store.loadConnections(search: search) } catch {} }
            .onChange(of: store.liveRevision) { _, _ in Task { await store.loadConnections(search: search) } }
            .task(id: "\(NotificationCoordinator.shared.openedMatchID ?? "")-\(store.accountID)") {
                guard let id = NotificationCoordinator.shared.openedMatchID, !store.accountID.isEmpty, !store.isPreview else { return }
                let account = store.accountID
                do {
                    let page: ConnectionsPage = try await store.api.request("/v1/me/connections?matchId=\(APIClient.segment(id))")
                    guard account == store.accountID, !Task.isCancelled else { return }
                    NotificationCoordinator.shared.openedMatchID = nil
                    notifiedConnection = page.connections.first
                    if notifiedConnection == nil { store.connectionsError = "This connection is no longer available." }
                } catch { store.connectionsError = error.localizedDescription }
            }
            .navigationDestination(item: $notifiedConnection) { ConversationView(destination: .connection($0)) }
            .searchable(text: $search, prompt: "Find a connection")
            .refreshable { await store.loadConnections(search: search) }
            .navigationDestination(for: Connection.self) { ConnectionDetailView(connection: $0) }
    }
}

struct ConnectionDetailView: View {
    let connection: Connection
    @Environment(AppStore.self) private var store
    @State private var profile: Profile?
    @State private var error: String?
    @State private var loading = true
    @State private var showReport = false
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 25) {
                ProfileGallery(profile: profile).frame(height: 355).clipShape(RoundedRectangle(cornerRadius: 26))
                HStack(alignment: .center) {
                    VStack(alignment: .leading, spacing: 8) {
                        Text(connection.partnerName + (profile?.age.map { ", \($0)" } ?? "")).font(.largeTitle.bold()).tracking(-0.8)
                        if let location = profile?.location, !location.isEmpty { Label(location, systemImage: "mappin").font(.subheadline).foregroundStyle(Palette.secondary) }
                    }
                    Spacer()
                }
                if let error { ErrorNotice(message: error) { Task { await load() } } }
                if loading { ProgressView("Getting to know the details…") }
                if let intent = profile?.lookingFor?.nonEmpty { Pill(text: intent, icon: "heart") }
                if profile?.headline?.nonEmpty != nil || profile?.bio?.nonEmpty != nil {
                    VStack(alignment: .leading, spacing: 14) {
                        Eyebrow(text: "In \(connection.partnerName)’s words")
                        if let headline = profile?.headline?.nonEmpty { Text(headline).font(.title2.weight(.medium)).lineSpacing(3) }
                        if let bio = profile?.bio?.nonEmpty { Text(bio).font(.body).foregroundStyle(Palette.secondary).lineSpacing(5) }
                    }.padding(22).card()
                }
                if let interests = profile?.snapshotSummary?.interests, !interests.isEmpty {
                    VStack(alignment: .leading, spacing: 14) { SectionHeading(title: "A few favorite things"); FlowPills(values: interests) }
                }
                if let intro = connection.warmIntro {
                    VStack(alignment: .leading, spacing: 16) {
                        HStack { Image(systemName: "sparkle"); Eyebrow(text: "A note from your concierge") }
                        Text("What brought you together").font(.system(.title2, design: .default))
                        ForEach(intro.whyThisCouldWork, id: \.self) { reason in Label { Text(reason).fixedSize(horizontal: false, vertical: true) } icon: { Image(systemName: "leaf").font(.caption) }.font(.subheadline).foregroundStyle(Palette.secondary) }
                        Text("A starting point for getting to know each other.").font(.caption).foregroundStyle(Palette.secondary)
                    }.padding(22).background(Palette.softSurface, in: RoundedRectangle(cornerRadius: 24))
                }
                if let values = profile?.snapshotSummary?.values, !values.isEmpty {
                    SectionHeading(title: "What matters to \(connection.partnerName)")
                    FlowPills(values: values)
                }
                if let plan = connection.plan, let date = plan.startsAt?.isoDate {
                    VStack(alignment: .leading, spacing: 12) {
                        SectionHeading(title: "A little something to look forward to")
                        Label(plan.activity ?? "Your date", systemImage: "calendar")
                        Text(date.formatted(date: .abbreviated, time: .shortened))
                        if let venue = plan.venue { Text(venue).foregroundStyle(Palette.secondary) }
                    }.padding(22).card()
                }
                NavigationLink { DateJourneyView(connection: connection) } label: { Label("Make a date plan", systemImage: "calendar.badge.plus") }.buttonStyle(VeramiActionStyle(prominent: false)).accessibilityIdentifier("openDatePlan")
                Button("Report a concern") { showReport = true }.font(.subheadline).frame(maxWidth: .infinity, minHeight: 44).foregroundStyle(Palette.secondary)
            }.padding(24)
        }.screen().navigationTitle("Your introduction").navigationBarTitleDisplayMode(.inline)
            .safeAreaInset(edge: .bottom) {
                NavigationLink { ConversationView(destination: .connection(connection)) } label: { Label(connection.lastMessage == nil ? "Say hello" : "Continue the conversation", systemImage: "bubble.left") }
                    .buttonStyle(VeramiActionStyle()).accessibilityIdentifier("openConversation")
                    .padding(.horizontal, 22).padding(.vertical, 12).background(Palette.canvas)
            }
            .task { await load() }
            .sheet(isPresented: $showReport) { ReportView(connection: connection) }
    }
    private func load() async {
        loading = true; error = nil
        defer { loading = false }
        if store.isPreview { profile = PreviewContent.profile(for: connection); return }
        do { let payload: ProfileEnvelope = try await store.api.request("/v1/me/matches/\(APIClient.segment(connection.id))/profile"); profile = payload.profile }
        catch is CancellationError {} catch { self.error = error.localizedDescription }
    }
}

struct ProfileArtwork: View {
    let profile: Profile?
    var fallbackPhoto: String? = nil
    @Environment(AppStore.self) private var store
    private var path: String? { profile?.photos.first ?? fallbackPhoto }
    private var hasPhoto: Bool { MemberPhotoCache.url(path) != nil || (store.isPreview && PreviewContent.portraitAsset(for: path) != nil) }
    var body: some View {
        GeometryReader { proxy in
            if hasPhoto {
                MemberPhoto(path: path).frame(width: proxy.size.width, height: proxy.size.height).clipped()
            } else {
                ZStack {
                    Palette.softSurface
                    VStack(spacing: 12) {
                        Image(systemName: "person.crop.circle").font(.system(size: 64, weight: .ultraLight))
                        Text(profile == nil ? "Opening their profile…" : "Their story starts here").font(.subheadline)
                    }.foregroundStyle(Palette.secondary)
                }
            }
        }.accessibilityLabel(hasPhoto ? (store.isPreview ? "Fictional preview portrait" : "Profile photo") : "No profile photo available")
    }
}
struct FlowPills: View {
    let values: [String]
    var body: some View { LazyVGrid(columns: [GridItem(.adaptive(minimum: 125), alignment: .leading)], alignment: .leading, spacing: 10) { ForEach(Array(Set(values)).sorted(), id: \.self) { Pill(text: $0).frame(maxWidth: .infinity, alignment: .leading) } } }
}

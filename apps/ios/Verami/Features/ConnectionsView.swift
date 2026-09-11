import SwiftUI

struct ConnectionsView: View {
    @Environment(AppStore.self) private var store
    @State private var search = ""
    @State private var notifiedConnection: Connection?
    private var filtered: [Connection] { store.connections.filter { search.isEmpty || $0.partnerName.localizedCaseInsensitiveContains(search) } }
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                Eyebrow(text: "People, with possibility")
                Text("Good conversations\nstart here.").font(.system(size: 37, design: .default)).tracking(-1.2)
                Text("Take your time. Be curious. Be yourself.").font(.subheadline).foregroundStyle(Palette.secondary)
                if let error = store.connectionsError { ErrorNotice(message: error) { Task { await store.loadConnections(search: search) } } }
                if store.connectionsLoading && filtered.isEmpty { ProgressView("Finding your connections…") }
                if filtered.isEmpty && !store.connectionsLoading {
                    EmptyState(icon: "bubble.left.and.bubble.right", title: search.isEmpty ? "Your next hello is ahead." : "No connections found", detail: search.isEmpty ? "Thoughtful introductions will appear here when they’re ready." : "Try another name.")
                } else {
                    SectionHeading(title: "Your connections", subtitle: "\(filtered.count) \(filtered.count == 1 ? "person" : "people") to get to know")
                    ForEach(filtered) { connection in
                        NavigationLink(value: connection) {
                            HStack(alignment: .top, spacing: 15) {
                                Group {
                                    if let photo = connection.photos?.first { MemberPhoto(path: photo).frame(width: 58, height: 58).clipShape(Circle()) }
                                    else { Avatar(name: connection.partnerName, size: 58) }
                                }
                                VStack(alignment: .leading, spacing: 7) {
                                    HStack { Text(connection.partnerName).font(.headline); Spacer(); if connection.unread { Circle().fill(Palette.primary).frame(width: 8, height: 8).accessibilityLabel("Unread messages") } }
                                    Text(connection.lastMessage?.text ?? connection.warmIntro?.headline ?? "A new introduction, just for you.").font(.subheadline).foregroundStyle(Palette.secondary).lineLimit(2).multilineTextAlignment(.leading)
                                    Text(connection.introWindowClosed ? "Conversation closed" : connection.lastMessage == nil ? "A new introduction" : "Continue your conversation").font(.caption).foregroundStyle(Palette.accent)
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
                ProfileGallery(profile: profile).frame(height: 420).clipShape(RoundedRectangle(cornerRadius: 26))
                HStack(alignment: .center) {
                    VStack(alignment: .leading, spacing: 8) {
                        Text(connection.partnerName + (profile?.age.map { ", \($0)" } ?? "")).font(.system(size: 39, design: .default)).tracking(-1)
                        if let location = profile?.location, !location.isEmpty { Label(location, systemImage: "mappin").font(.subheadline).foregroundStyle(Palette.secondary) }
                    }
                    Spacer()
                    Image(systemName: "leaf").font(.title).foregroundStyle(Palette.secondary)
                }
                if let error { ErrorNotice(message: error) { Task { await load() } } }
                if loading { ProgressView("Getting to know the details…") }
                if let headline = profile?.headline?.nonEmpty { Text(headline).font(.system(.title2, design: .default)).lineSpacing(4) }
                if let bio = profile?.bio?.nonEmpty { Text(bio).font(.body).foregroundStyle(Palette.secondary).lineSpacing(5) }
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
                NavigationLink { ConversationView(destination: .connection(connection)) } label: {
                    Label(connection.lastMessage == nil ? "Say hello" : "Continue the conversation", systemImage: "bubble.left").font(.body.weight(.semibold)).frame(maxWidth: .infinity, minHeight: 56).foregroundStyle(.white).background(Palette.primary, in: RoundedRectangle(cornerRadius: 18))
                }.accessibilityIdentifier("openConversation")
                NavigationLink { DateJourneyView(connection: connection) } label: { Label("Make a date plan", systemImage: "calendar.badge.plus").frame(maxWidth: .infinity, minHeight: 52) }.accessibilityIdentifier("openDatePlan")
                Button("Report a concern") { showReport = true }.font(.subheadline).frame(maxWidth: .infinity, minHeight: 44).foregroundStyle(Palette.secondary)
            }.padding(24)
        }.screen().navigationTitle("Your introduction").navigationBarTitleDisplayMode(.inline)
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
    private var url: URL? { MemberPhotoCache.url(profile?.photos.first) }
    var body: some View {
        GeometryReader { proxy in
            if let url {
                MemberPhoto(path: url.absoluteString).frame(width: proxy.size.width, height: proxy.size.height).clipped()
            } else {
                ConnectionArtwork().overlay(alignment: .bottomLeading) {
                    if let name = profile?.displayName { Text(name).font(.system(size: 70, weight: .regular, design: .default)).tracking(-3).foregroundStyle(Palette.interactive).padding(24).accessibilityHidden(true) }
                }
            }
        }.accessibilityLabel(url == nil ? "Profile illustration" : "Profile photo")
    }
}
struct FlowPills: View {
    let values: [String]
    var body: some View { ViewThatFits(in: .horizontal) { HStack { ForEach(values.prefix(3), id: \.self) { Pill(text: $0) } }; VStack(alignment: .leading) { ForEach(values, id: \.self) { Pill(text: $0) } } } }
}

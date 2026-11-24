import Foundation
import Observation

@MainActor @Observable
final class AppStore {
    enum Phase { case welcome, member }
    enum Tab: String, CaseIterable { case today = "Today", connections = "Connections", vera = "Vera", you = "You" }
    var phase: Phase = .welcome
    var tab: Tab = .today
    var isPreview = false
    var dashboard: Dashboard?
    var profile: Profile?
    var loading = false
    var error: String?
    var needsSetup = false
    var previewIntake: IntakeDraft?
    var previewIntakeStep = 0
    var previewDateJourneys: [String: DateJourney] = [:]
    var configuration: MobileConfiguration?
    var connectionItems: [Connection] = []
    var connectionsCursor: String?
    var connectionsLoading = false
    var connectionsError: String?
    var liveRevision = 0
    var liveStatus = ""
    let preferenceDrafts = PreferenceDrafts()
    var memberMembership: MemberMembership?
    var membershipLoading = false
    var membershipError: String?
    var previewCredentials: [CredentialClaim] = []
    var previewEmail = EmailPreferences.preview
    var previewPush = NotificationPreferences()
    var previewPreferences = MemberPreferences.preview
    let drafts = ConversationDrafts()
    private var connectionQuery = ""
    private var connectionGeneration = 0
    private var eventCursor: String?
    let api: APIClient
    let keychain: KeychainStore
    private let defaults: UserDefaults
    private var generation = 0
    init(api: APIClient = APIClient(), keychain: KeychainStore = .init(), defaults: UserDefaults = .standard) {
        self.api = api; self.keychain = keychain; self.defaults = defaults
    }
    /// Stored in app data, which is deleted with the app; Keychain items are not.
    static let installMarkerKey = "verami.installMarker"

    func restore() async {
        if ProcessInfo.processInfo.arguments.contains("--preview") {
            startPreview()
            #if DEBUG
            if ProcessInfo.processInfo.arguments.contains("--preview-onboarding") { profile = nil; dashboard = nil; connectionItems = []; needsSetup = true }
            #endif
            return
        }
        do {
            if !defaults.bool(forKey: Self.installMarkerKey) {
                // A fresh install (or a reinstall) starts signed out, even if an older session is still in the Keychain.
                let leftover = try? keychain.read()
                try keychain.clear()
                defaults.set(true, forKey: Self.installMarkerKey)
                if let leftover {
                    let _: OKResponse? = try? await api.request("/v1/auth/native/logout", method: "POST", body: APIClient.json(["refreshToken": leftover.refreshToken]), authenticated: false)
                }
                return
            }
            guard try keychain.read() != nil else { return }
            phase = .member
            await refresh()
        } catch { self.error = "Your saved session couldn’t be opened. Please sign in again." }
    }
    func startPreview() {
        generation += 1
        connectionItems = PreviewContent.connections
        isPreview = true; dashboard = PreviewContent.dashboard; profile = PreviewContent.profile
        error = nil; needsSetup = false; phase = .member; tab = .today
    }
    func signedIn(_ credentials: SessionCredentials) async throws {
        try preferenceDrafts.clear()
        try drafts.clear()
        MemberPhotoCache.shared.clear()
        try await api.replaceSession(credentials)
        generation += 1
        memberMembership = nil; membershipError = nil; membershipLoading = false
        configuration = nil; connectionItems = []; eventCursor = nil
        isPreview = false; dashboard = nil; profile = nil; error = nil; phase = .member
        await refresh()
    }
    func refresh() async {
        guard !isPreview else { return }
        guard !loading else { return }
        let requestGeneration = generation
        loading = true; error = nil
        defer { if generation == requestGeneration { loading = false } }
        do {
            if configuration == nil {
                let config: MobileConfiguration = try await api.request("/v1/mobile/config")
                guard generation == requestGeneration else { return }
                configuration = config; needsSetup = !config.user.intakeComplete
            }
            let nextDashboard: Dashboard = try await api.request("/v1/me/dashboard")
            guard generation == requestGeneration else { return }
            dashboard = nextDashboard; needsSetup = nextDashboard.intake.status != "submitted"
            // New members can have a valid account and saved intake before a
            // profile exists. Keep their dashboard and treat only that specific
            // response as an expected onboarding state; real failures still surface.
            do {
                let nextProfile: ProfileEnvelope = try await api.request("/v1/me/profile")
                guard generation == requestGeneration else { return }
                profile = nextProfile.profile
            } catch APIError.profileNotFound where needsSetup {
                guard generation == requestGeneration else { return }
                profile = nil
            }
        } catch {
            guard generation == requestGeneration else { return }
            if case APIError.unauthorized = error {
                await signOut()
            } else if case APIError.server(403, _) = error { needsSetup = true }
            self.error = error.localizedDescription
        }
    }
    func signOut() async {
        let preview = isPreview
        let credentials = try? keychain.read()
        do { try preferenceDrafts.clear(); try drafts.clear() } catch { self.error = "Your saved drafts could not be cleared. Please try again."; return }
        do { if !preview { try await api.replaceSession(nil) } }
        catch { self.error = "We couldn’t clear the saved session. Please try signing out again."; return }
        generation += 1
        connectionGeneration += 1; configuration = nil; connectionItems = []; connectionsCursor = nil; connectionsError = nil; connectionsLoading = false; eventCursor = nil
        MemberPhotoCache.shared.clear()
        NotificationCoordinator.shared.clear()
        memberMembership = nil; membershipError = nil; membershipLoading = false; previewEmail = .preview; previewPush = .init(); previewCredentials = []
        previewPreferences = .preview; dashboard = nil; profile = nil; previewDateJourneys = [:]; previewIntake = nil; previewIntakeStep = 0; isPreview = false; phase = .welcome; tab = .today; error = nil; loading = false
        if !preview, let credentials {
            let _: OKResponse? = try? await api.request("/v1/auth/native/logout", method: "POST", body: APIClient.json(["refreshToken": credentials.refreshToken]), authenticated: false)
        }
    }
    func saveProfile(_ edited: Profile) async throws {
        if isPreview { profile = edited; return }
        struct Update: Encodable {
            let displayName: String
            let pronouns: String?
            let city: String?
            let state: String?
            let headline: String?
            let lookingFor: String?
            let bio: String?
            // Synthesized encoding omits nil, which the server reads as "unchanged". Send explicit null to clear a field.
            enum CodingKeys: String, CodingKey { case displayName, pronouns, city, state, headline, lookingFor, bio }
            func encode(to encoder: Encoder) throws {
                var container = encoder.container(keyedBy: CodingKeys.self)
                try container.encode(displayName, forKey: .displayName)
                try container.encode(pronouns, forKey: .pronouns)
                try container.encode(city, forKey: .city)
                try container.encode(state, forKey: .state)
                try container.encode(headline, forKey: .headline)
                try container.encode(lookingFor, forKey: .lookingFor)
                try container.encode(bio, forKey: .bio)
            }
        }
        let payload = Update(displayName: edited.displayName.trimmingCharacters(in: .whitespacesAndNewlines), pronouns: edited.pronouns, city: edited.city, state: edited.state, headline: edited.headline, lookingFor: edited.lookingFor, bio: edited.bio)
        let revision = generation
        let response: ProfileEnvelope = try await api.request("/v1/me/profile", method: "PATCH", body: APIClient.json(payload))
        guard revision == generation else { throw CancellationError() }
        profile = response.profile
    }
    var accountID: String { configuration?.user.id ?? dashboard?.user.id ?? "" }
    var email: String { configuration?.user.email ?? dashboard?.user.email ?? profile?.email ?? "" }
    var connections: [Connection] { isPreview ? PreviewContent.connections : connectionItems }
    func loadConnections(search: String = "", more: Bool = false) async {
        guard !isPreview else { return }
        if more && (connectionsLoading || connectionsCursor == nil) { return }
        if !more { connectionGeneration += 1; connectionQuery = search }
        let revision = connectionGeneration, sessionRevision = generation
        let cursor = more ? connectionsCursor : nil
        connectionsLoading = true; connectionsError = nil
        defer { if revision == connectionGeneration { connectionsLoading = false } }
        do {
            var path = "/v1/me/connections?limit=20&search=\(APIClient.segment(connectionQuery))"
            if let cursor { path += "&before=\(APIClient.segment(cursor))" }
            let page: ConnectionsPage = try await api.request(path)
            guard sessionRevision == generation, revision == connectionGeneration, !Task.isCancelled else { return }
            if more { let ids = Set(connectionItems.map(\.id)); connectionItems += page.connections.filter { !ids.contains($0.id) } }
            else { connectionItems = page.connections }
            connectionsCursor = page.nextCursor
        } catch is CancellationError {} catch {
            guard sessionRevision == generation, revision == connectionGeneration else { return }
            if case APIError.unauthorized = error { await signOut() } else { connectionsError = error.localizedDescription }
        }
    }
    func refreshMembership() async {
        if isPreview { memberMembership = .preview; return }
        guard configuration?.membershipEnabled == true, !membershipLoading else { return }
        let revision = generation
        membershipLoading = true; membershipError = nil
        defer { if revision == generation { membershipLoading = false } }
        do {
            let result: MemberMembership = try await api.request("/v1/me/membership")
            guard revision == generation, !Task.isCancelled else { return }
            memberMembership = result
        } catch is CancellationError {} catch {
            guard revision == generation else { return }
            if case APIError.unauthorized = error { await signOut() } else { membershipError = error.localizedDescription }
        }
    }
    func registerNotificationDevice() async {
        guard !isPreview, phase == .member, configuration?.pushEnabled == true, let token = NotificationCoordinator.shared.token else { return }
        #if targetEnvironment(simulator)
        return
        #else
        struct Device: Decodable, Sendable { let id: String }
        do {
            let environment = (Bundle.main.object(forInfoDictionaryKey: "APNSEnvironment") as? String) == "production" ? "production" : "sandbox"
            let _: Device = try await api.request("/v1/mobile/devices", method: "POST", body: APIClient.json(["token": token, "environment": environment]))
        } catch { NotificationCoordinator.shared.error = "Notification registration will retry when you return to the app." }
        #endif
    }
    func runForegroundUpdates() async {
        guard phase == .member, !isPreview else { return }
        await refresh()
        await NotificationCoordinator.shared.refresh()
        await registerNotificationDevice()
        let revision = generation
        var retry: UInt64 = 1
        while !Task.isCancelled && phase == .member && generation == revision {
            let delivered = liveRevision
            do {
                if configuration?.eventsEnabled == true {
                    liveStatus = "Connected"
                    try await api.consumeChanges(after: eventCursor) { [weak self] cursor, _ in
                        await self?.changed(cursor: cursor, generation: revision)
                    }
                } else {
                    try await Task.sleep(for: .seconds(15))
                    await changed(cursor: nil, generation: revision)
                }
                retry = 1
            } catch is CancellationError { return } catch {
                if case APIError.unauthorized = error { await signOut(); return }
                liveStatus = "Reconnecting… Your draft is saved."
                // A stream that delivered events was healthy; drop reconnect backoff to the minimum.
                if liveRevision != delivered { retry = 1 }
            }
            do { try await Task.sleep(for: .seconds(retry)) } catch { return }
            retry = min(retry * 2, 30)
        }
    }
    /// The server lowers its unread count when a conversation is marked read, but the dashboard only
    /// shows it on the next load. Reload once when this marks an unread conversation as read.
    func conversationRead(_ matchID: String) async {
        guard !isPreview else { return }
        let wasUnread = connectionItems.contains { $0.id == matchID && $0.unread }
            || dashboard?.messages.matches.contains { $0.id == matchID && $0.unread } == true
        guard wasUnread else { return }
        if let index = connectionItems.firstIndex(where: { $0.id == matchID }) { connectionItems[index].unread = false }
        await refresh()
    }
    private func changed(cursor: String?, generation revision: Int) async {
        guard revision == generation, !Task.isCancelled else { return }
        if let cursor { eventCursor = cursor }
        liveStatus = "Connected"; liveRevision += 1
        await refresh()
    }
    var firstName: String { (profile?.displayName.nonEmpty ?? dashboard?.user.name ?? "there").components(separatedBy: " ").first ?? "there" }
}

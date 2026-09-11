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
    let api: APIClient
    let keychain = KeychainStore()
    private var generation = 0
    init(api: APIClient = APIClient()) { self.api = api }

    func restore() async {
        if ProcessInfo.processInfo.arguments.contains("--preview") { startPreview(); return }
        do {
            guard try keychain.read() != nil else { return }
            phase = .member
            await refresh()
        } catch { self.error = "Your saved session couldn’t be opened. Please sign in again." }
    }
    func startPreview() {
        generation += 1
        isPreview = true; dashboard = PreviewContent.dashboard; profile = PreviewContent.profile
        error = nil; needsSetup = false; phase = .member; tab = .today
    }
    func signedIn(_ credentials: SessionCredentials) async throws {
        try await api.replaceSession(credentials)
        generation += 1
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
            async let summary: Dashboard = api.request("/v1/me/dashboard")
            async let member: ProfileEnvelope = api.request("/v1/me/profile")
            let (nextDashboard, nextProfile) = try await (summary, member)
            guard generation == requestGeneration else { return }
            dashboard = nextDashboard; profile = nextProfile.profile; needsSetup = nextDashboard.intake.status != "submitted"
        } catch {
            guard generation == requestGeneration else { return }
            if case APIError.unauthorized = error {
                try? await api.replaceSession(nil); dashboard = nil; profile = nil; phase = .welcome
            } else if case APIError.server(403, _) = error { needsSetup = true }
            self.error = error.localizedDescription
        }
    }
    func signOut() async {
        let preview = isPreview
        let credentials = try? keychain.read()
        do { if !preview { try await api.replaceSession(nil) } }
        catch { self.error = "We couldn’t clear the saved session. Please try signing out again."; return }
        generation += 1
        MemberPhotoCache.shared.clear()
        dashboard = nil; profile = nil; previewIntake = nil; previewIntakeStep = 0; isPreview = false; phase = .welcome; tab = .today; error = nil; loading = false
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
        }
        let payload = Update(displayName: edited.displayName.trimmingCharacters(in: .whitespacesAndNewlines), pronouns: edited.pronouns, city: edited.city, state: edited.state, headline: edited.headline, lookingFor: edited.lookingFor, bio: edited.bio)
        let response: ProfileEnvelope = try await api.request("/v1/me/profile", method: "PATCH", body: APIClient.json(payload))
        profile = response.profile
    }
    var connections: [Connection] { dashboard?.messages.matches ?? [] }
    var firstName: String { (profile?.displayName.nonEmpty ?? dashboard?.user.name ?? "there").components(separatedBy: " ").first ?? "there" }
}

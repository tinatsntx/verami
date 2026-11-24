import XCTest
@testable import Verami

private final class NetworkFixture: @unchecked Sendable {
    static let shared = NetworkFixture()
    private let lock = NSLock()
    private var requests: [URLRequest] = []
    private var handler: @Sendable (URLRequest) -> (Int, Data, Double) = { _ in (500, Data(), 0) }
    func reset(_ handler: @escaping @Sendable (URLRequest) -> (Int, Data, Double)) { lock.lock(); defer { lock.unlock() }; requests = []; self.handler = handler }
    func respond(_ request: URLRequest) -> (Int, Data, Double) { lock.lock(); requests.append(request); let h = handler; lock.unlock(); return h(request) }
    var recorded: [URLRequest] { lock.lock(); defer { lock.unlock() }; return requests }
}
private final class LockedData: @unchecked Sendable {
    private let lock = NSLock()
    private var stored: Data?
    var value: Data? { get { lock.lock(); defer { lock.unlock() }; return stored } set { lock.lock(); stored = newValue; lock.unlock() } }
}
private final class MockURLProtocol: URLProtocol, @unchecked Sendable {
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        let (status, data, delay) = NetworkFixture.shared.respond(request)
        DispatchQueue.global().asyncAfter(deadline: .now() + delay) { [self] in
            let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: nil, headerFields: ["Content-Type": "application/json"])!
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: data); client?.urlProtocolDidFinishLoading(self)
        }
    }
    override func stopLoading() {}
}
@MainActor
final class NetworkTests: XCTestCase {
    private static let newMemberConfiguration = Data(#"{"user":{"id":"new-member","email":"new@example.invalid","intakeComplete":false},"journeyEnabled":true,"eventsEnabled":false,"pushEnabled":false,"rcfaEnabled":true}"#.utf8)
    private static func dashboardFixture(status: String = "not_started") -> Data {
        Data("""
        {"user":{"id":"new-member","name":"New","email":"new@example.invalid"},"counts":{"unreadMessages":0,"newMatches":0},"intake":{"status":"\(status)"},"profileReadinessPercent":0,"verification":{"phoneVerified":false,"selfieStatus":"none"},"membership":{"status":"inactive","tier":"FREE_CORE"},"messages":{"matches":[]}}
        """.utf8)
    }
    func testNewMemberWithoutProfileKeepsDashboardAndCanResumeOnboarding() async throws {
        let keychain = KeychainStore(service: "verami.tests.\(UUID().uuidString)"); defer { try? keychain.clear() }
        try keychain.save(.init(accessToken: "new-member", refreshToken: "refresh", expiresAt: .distantFuture))
        let config = Self.newMemberConfiguration, dashboard = Self.dashboardFixture()
        NetworkFixture.shared.reset { request in
            switch request.url!.path {
            case "/v1/mobile/config": return (200, config, 0)
            case "/v1/me/dashboard": return (200, dashboard, 0)
            case "/v1/me/profile": return (404, Data(#"{"error":{"code":"PROFILE_NOT_FOUND","message":"profile_not_found","requestId":null}}"#.utf8), 0)
            default: return (500, Data(), 0)
            }
        }
        let store = AppStore(api: client(keychain))
        for _ in 0..<2 {
            await store.refresh()
            XCTAssertNil(store.error)
            XCTAssertEqual(store.dashboard?.user.id, "new-member")
            XCTAssertTrue(store.needsSetup)
            XCTAssertNil(store.profile)
            XCTAssertFalse(store.loading)
        }
    }
    func testMissingProfileDoesNotHideFailuresOrUndoCompletedOnboarding() async throws {
        let keychain = KeychainStore(service: "verami.tests.\(UUID().uuidString)"); defer { try? keychain.clear() }
        try keychain.save(.init(accessToken: "member", refreshToken: "refresh", expiresAt: .distantFuture))
        let config = Self.newMemberConfiguration
        for (intake, status, code) in [("not_started", 503, "UNAVAILABLE"), ("not_started", 404, "NOT_FOUND"), ("submitted", 404, "PROFILE_NOT_FOUND")] {
            let dashboard = Self.dashboardFixture(status: intake)
            NetworkFixture.shared.reset { request in
                switch request.url!.path {
                case "/v1/mobile/config": return (200, config, 0)
                case "/v1/me/dashboard": return (200, dashboard, 0)
                default: return (status, Data("{\"error\":{\"code\":\"\(code)\",\"message\":\"Try again.\"}}".utf8), 0)
                }
            }
            let store = AppStore(api: client(keychain))
            await store.refresh()
            XCTAssertNotNil(store.error)
            XCTAssertEqual(store.dashboard?.intake.status, intake)
            XCTAssertEqual(store.needsSetup, intake != "submitted")
            XCTAssertFalse(store.loading)
        }
    }
    func testProfileAppearsAfterOnboardingWithoutSigningInAgain() async throws {
        let keychain = KeychainStore(service: "verami.tests.\(UUID().uuidString)"); defer { try? keychain.clear() }
        try keychain.save(.init(accessToken: "member", refreshToken: "refresh", expiresAt: .distantFuture))
        let config = Self.newMemberConfiguration, draftDashboard = Self.dashboardFixture(status: "in_progress")
        NetworkFixture.shared.reset { request in
            switch request.url!.path {
            case "/v1/mobile/config": return (200, config, 0)
            case "/v1/me/dashboard": return (200, draftDashboard, 0)
            default: return (404, Data(#"{"error":{"code":"PROFILE_NOT_FOUND","message":"profile_not_found"}}"#.utf8), 0)
            }
        }
        let store = AppStore(api: client(keychain))
        await store.refresh()
        XCTAssertTrue(store.needsSetup)
        XCTAssertNil(store.error)
        let submittedDashboard = Self.dashboardFixture(status: "submitted")
        NetworkFixture.shared.reset { request in
            if request.url!.path == "/v1/me/dashboard" { return (200, submittedDashboard, 0) }
            return (200, Data(#"{"profile":{"displayName":"New Member","photos":[]}}"#.utf8), 0)
        }
        await store.refresh()
        XCTAssertFalse(store.needsSetup)
        XCTAssertNil(store.error)
        XCTAssertEqual(store.profile?.displayName, "New Member")
        XCTAssertEqual(store.dashboard?.intake.status, "submitted")
    }
    func testMissingProfileIsRecognizedByStatusAndCodeNotMessage() {
        let missing = Data(#"{"error":{"code":"PROFILE_NOT_FOUND","message":"profile_not_found"}}"#.utf8)
        XCTAssertEqual(APIClient.responseError(status: 404, data: missing), .profileNotFound)
        XCTAssertNotEqual(APIClient.responseError(status: 500, data: missing), .profileNotFound)
        XCTAssertNotEqual(APIClient.responseError(status: 404, data: Data(#"{"error":{"code":"NOT_FOUND","message":"profile_not_found"}}"#.utf8)), .profileNotFound)
        XCTAssertFalse(APIError.profileNotFound.localizedDescription.contains("profile_not_found"))
    }
    private func client(_ keychain: KeychainStore = .init(service: "verami.tests.network")) -> APIClient {
        let config = URLSessionConfiguration.ephemeral; config.protocolClasses = [MockURLProtocol.self]
        return APIClient(session: URLSession(configuration: config), keychain: keychain)
    }
    func testNetworkStatusAndMalformedResponseHandling() async throws {
        let api = client()
        NetworkFixture.shared.reset { _ in (401, Data(), 0) }
        do { let _: OKResponse = try await api.request("/private", authenticated: false); XCTFail("Accepted a 401") } catch { XCTAssertEqual(error as? APIError, .unauthorized) }
        NetworkFixture.shared.reset { _ in (200, Data("bad JSON".utf8), 0) }
        do { let _: OKResponse = try await api.request("/private", authenticated: false); XCTFail("Accepted malformed JSON") } catch { XCTAssertEqual(error as? APIError, .invalidResponse) }
    }
    func testConcurrentRequestsRefreshExactlyOnceAndUseRotatedToken() async throws {
        let keychain = KeychainStore(service: "verami.tests.\(UUID().uuidString)"); defer { try? keychain.clear() }
        try keychain.save(.init(accessToken: "expired", refreshToken: "refresh", expiresAt: .distantPast))
        NetworkFixture.shared.reset { request in request.url!.path.hasSuffix("refresh")
            ? (200, Data(#"{"accessToken":"new-access","refreshToken":"new-refresh","expiresIn":900}"#.utf8), 0.03)
            : (200, Data(#"{"ok":true}"#.utf8), 0) }
        let api = client(keychain)
        async let a: OKResponse = api.request("/one"); async let b: OKResponse = api.request("/two")
        let _ = try await (a, b)
        let requests = NetworkFixture.shared.recorded
        XCTAssertEqual(requests.filter { $0.url!.path.hasSuffix("refresh") }.count, 1)
        XCTAssertTrue(requests.filter { !$0.url!.path.hasSuffix("refresh") }.allSatisfy { $0.value(forHTTPHeaderField: "Authorization") == "Bearer new-access" })
        XCTAssertEqual(try keychain.read()?.refreshToken, "new-refresh")
    }
    func testLateResponseCannotCrossAnAccountChange() async throws {
        let keychain = KeychainStore(service: "verami.tests.\(UUID().uuidString)"); defer { try? keychain.clear() }
        let api = client(keychain)
        try await api.replaceSession(.init(accessToken: "member-one", refreshToken: "one", expiresAt: .distantFuture))
        let began = expectation(description: "member request started")
        NetworkFixture.shared.reset { _ in began.fulfill(); return (200, Data(#"{"ok":true}"#.utf8), 0.2) }
        let pending = Task { () -> OKResponse in try await api.request("/private") }
        await fulfillment(of: [began], timeout: 2)
        try await api.replaceSession(.init(accessToken: "member-two", refreshToken: "two", expiresAt: .distantFuture))
        do { _ = try await pending.value; XCTFail("A previous member's response escaped") } catch { XCTAssertTrue(error is CancellationError) }
        XCTAssertEqual(try keychain.read()?.accessToken, "member-two")
    }
    func testEmailSaveSucceedsWhenPushIsUnavailableAndOnlySendsChangedFields() async throws {
        let keychain = KeychainStore(service: "verami.tests.\(UUID().uuidString)"); defer { try? keychain.clear() }
        try keychain.save(.init(accessToken: "member", refreshToken: "refresh", expiresAt: .distantFuture))
        NetworkFixture.shared.reset { request in
            if request.url!.path.contains("notifications") { return (403, Data(), 0) }
            return (200, Data((request.httpMethod == "PATCH" ? #"{"data":{"launch":true,"product":false,"canSubscribe":true}}"# : #"{"data":{"launch":false,"product":false,"canSubscribe":true}}"#).utf8), 0)
        }
        let settings = CommunicationSettings(), api = client(keychain)
        await settings.loadPush(api: api); XCTAssertNotNil(settings.pushError); XCTAssertFalse(settings.pushLoaded)
        await settings.loadEmail(api: api); settings.email.launch = true
        await settings.saveEmail(api: api)
        XCTAssertEqual(settings.emailResult, "Email preferences saved."); XCTAssertTrue(settings.savedEmail?.launch == true)
        let patches = NetworkFixture.shared.recorded.filter { $0.httpMethod == "PATCH" }
        XCTAssertEqual(patches.count, 1)
        XCTAssertEqual(patches[0].url?.path, "/v1/account/email-preferences")
    }
    func testFailedEmailLoadCannotOverwritePreferencesAndRetryKeepsEdits() async throws {
        let keychain = KeychainStore(service: "verami.tests.\(UUID().uuidString)"); defer { try? keychain.clear() }
        try keychain.save(.init(accessToken: "member", refreshToken: "refresh", expiresAt: .distantFuture))
        let api = client(keychain), settings = CommunicationSettings()
        NetworkFixture.shared.reset { _ in (503, Data(), 0) }
        await settings.loadEmail(api: api); await settings.saveEmail(api: api)
        XCTAssertEqual(NetworkFixture.shared.recorded.count, 1); XCTAssertNil(settings.savedEmail)
        settings.email = .preview; settings.savedEmail = .preview; settings.email.product = true
        await settings.saveEmail(api: api)
        XCTAssertNotNil(settings.emailError); XCTAssertTrue(settings.email.product); XCTAssertFalse(settings.savedEmail!.product)
        NetworkFixture.shared.reset { _ in (200, Data(#"{"data":{"launch":false,"product":false,"canSubscribe":false}}"#.utf8), 0) }
        await settings.saveEmail(api: api, unsubscribeAll: true)
        XCTAssertEqual(settings.emailResult, "Unsubscribed from all optional emails.")
        XCTAssertFalse(settings.email.product)
    }
    func testClearingProfileFieldsSendsExplicitNulls() async throws {
        let keychain = KeychainStore(service: "verami.tests.\(UUID().uuidString)"); defer { try? keychain.clear() }
        try keychain.save(.init(accessToken: "member", refreshToken: "refresh", expiresAt: .distantFuture))
        let body = LockedData()
        NetworkFixture.shared.reset { request in
            if let stream = request.httpBodyStream {
                stream.open(); defer { stream.close() }
                var data = Data(), buffer = [UInt8](repeating: 0, count: 4096)
                while stream.hasBytesAvailable { let count = stream.read(&buffer, maxLength: buffer.count); if count <= 0 { break }; data.append(buffer, count: count) }
                body.value = data
            }
            return (200, Data(#"{"profile":{"displayName":"Alex","photos":[]}}"#.utf8), 0)
        }
        let store = AppStore(api: client(keychain))
        let edited = try JSONDecoder().decode(Profile.self, from: Data(#"{"displayName":"Alex","photos":[]}"#.utf8))
        try await store.saveProfile(edited)
        let sent = try XCTUnwrap(JSONSerialization.jsonObject(with: XCTUnwrap(body.value)) as? [String: Any])
        for key in ["pronouns", "city", "state", "headline", "lookingFor", "bio"] {
            XCTAssertTrue(sent[key] is NSNull, "\(key) must be sent as null so the server clears it")
        }
    }
    func testRotatedCredentialsStayUsableWhenTheKeychainIsUnavailable() async throws {
        let keychain = KeychainStore(service: "verami.tests.\(UUID().uuidString)"); defer { try? keychain.clear() }
        try keychain.save(.init(accessToken: "expired", refreshToken: "refresh", expiresAt: .distantPast))
        NetworkFixture.shared.reset { request in
            if request.url!.path == "/v1/auth/native/refresh" {
                return (200, Data(#"{"accessToken":"rotated","refreshToken":"next","expiresIn":900}"#.utf8), 0)
            }
            return (200, Data(#"{"ok":true}"#.utf8), 0)
        }
        let api = client(keychain)
        let _: OKResponse = try await api.request("/first")
        // Simulate the Keychain losing the rotated item (locked device, failed write).
        try keychain.clear()
        let _: OKResponse = try await api.request("/second")
        let refreshes = NetworkFixture.shared.recorded.filter { $0.url?.path == "/v1/auth/native/refresh" }
        XCTAssertEqual(refreshes.count, 1)
        XCTAssertEqual(NetworkFixture.shared.recorded.last?.value(forHTTPHeaderField: "Authorization"), "Bearer rotated")
    }
    func testLogoutDuringRefreshCannotRestoreErasedCredentials() async throws {
        let keychain = KeychainStore(service: "verami.tests.\(UUID().uuidString)"); defer { try? keychain.clear() }
        try keychain.save(.init(accessToken: "expired", refreshToken: "refresh", expiresAt: .distantPast))
        let began = expectation(description: "refresh started")
        NetworkFixture.shared.reset { _ in began.fulfill(); return (200, Data(#"{"accessToken":"new","refreshToken":"next","expiresIn":900}"#.utf8), 0.2) }
        let api = client(keychain)
        let pending = Task { () -> OKResponse in try await api.request("/private") }
        await fulfillment(of: [began], timeout: 2)
        try await api.replaceSession(nil)
        do { let _ = try await pending.value; XCTFail("A signed-out request succeeded") } catch {}
        XCTAssertNil(try keychain.read())
    }
    func testServerRejectedTokenRefreshesOnceAndRetries() async throws {
        // The device clock is behind, so the app still thinks "stale" is valid; the server does not.
        let keychain = KeychainStore(service: "verami.tests.\(UUID().uuidString)"); defer { try? keychain.clear() }
        try keychain.save(.init(accessToken: "stale", refreshToken: "refresh", expiresAt: .distantFuture))
        NetworkFixture.shared.reset { request in
            if request.url!.path == "/v1/auth/native/refresh" {
                return (200, Data(#"{"accessToken":"fresh","refreshToken":"next","expiresIn":900}"#.utf8), 0)
            }
            return request.value(forHTTPHeaderField: "Authorization") == "Bearer fresh" ? (200, Data(#"{"ok":true}"#.utf8), 0) : (401, Data(), 0)
        }
        let api = client(keychain)
        let result: OKResponse = try await api.request("/private", method: "POST", body: Data("{}".utf8))
        XCTAssertTrue(result.ok)
        let recorded = NetworkFixture.shared.recorded
        XCTAssertEqual(recorded.map { $0.url!.path }, ["/private", "/v1/auth/native/refresh", "/private"])
        XCTAssertEqual(try keychain.read()?.refreshToken, "next")
    }
    func testRejectionAfterRefreshStillEndsTheSession() async throws {
        let keychain = KeychainStore(service: "verami.tests.\(UUID().uuidString)"); defer { try? keychain.clear() }
        try keychain.save(.init(accessToken: "stale", refreshToken: "refresh", expiresAt: .distantFuture))
        NetworkFixture.shared.reset { request in
            request.url!.path == "/v1/auth/native/refresh"
                ? (200, Data(#"{"accessToken":"fresh","refreshToken":"next","expiresIn":900}"#.utf8), 0)
                : (401, Data(), 0)
        }
        let api = client(keychain)
        do { let _: OKResponse = try await api.request("/private"); XCTFail("Accepted a repeated 401") } catch { XCTAssertEqual(error as? APIError, .unauthorized) }
        XCTAssertEqual(NetworkFixture.shared.recorded.filter { $0.url!.path == "/v1/auth/native/refresh" }.count, 1)
    }
    @MainActor func testFreshInstallStartsSignedOutAndRevokesTheLeftoverSession() async throws {
        let keychain = KeychainStore(service: "verami.tests.\(UUID().uuidString)"); defer { try? keychain.clear() }
        let suite = "verami.tests.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite)); defer { defaults.removePersistentDomain(forName: suite) }
        try keychain.save(.init(accessToken: "left-behind", refreshToken: "old-refresh", expiresAt: .distantFuture))
        let body = LockedData()
        NetworkFixture.shared.reset { request in
            if request.url!.path == "/v1/auth/native/logout", let stream = request.httpBodyStream {
                stream.open(); defer { stream.close() }
                var data = Data(), buffer = [UInt8](repeating: 0, count: 4096)
                while stream.hasBytesAvailable { let count = stream.read(&buffer, maxLength: buffer.count); if count <= 0 { break }; data.append(buffer, count: count) }
                body.value = data
                return (200, Data(#"{"ok":true}"#.utf8), 0)
            }
            return (500, Data(), 0)
        }
        let store = AppStore(api: client(keychain), keychain: keychain, defaults: defaults)
        await store.restore()
        XCTAssertEqual(store.phase, .welcome)
        XCTAssertNil(try keychain.read())
        let sent = try XCTUnwrap(JSONSerialization.jsonObject(with: try XCTUnwrap(body.value)) as? [String: String])
        XCTAssertEqual(sent["refreshToken"], "old-refresh")
        // Later launches keep a session the member signed in to after installing.
        try keychain.save(.init(accessToken: "member", refreshToken: "refresh", expiresAt: .distantFuture))
        let relaunched = AppStore(api: client(keychain), keychain: keychain, defaults: defaults)
        await relaunched.restore()
        XCTAssertEqual(relaunched.phase, .member)
        XCTAssertNotNil(try keychain.read())
    }
    func testServerTimestampsParseWithAndWithoutFractionalSeconds() throws {
        XCTAssertEqual(try XCTUnwrap("2026-09-10T09:00:00.250Z".isoDate).timeIntervalSince1970, 1_789_030_800.25, accuracy: 0.001)
        XCTAssertEqual(try XCTUnwrap("2026-09-10T09:00:00Z".isoDate).timeIntervalSince1970, 1_789_030_800, accuracy: 0.001)
        XCTAssertNil("not a date".isoDate)
        let merged = Message.merging(
            [Message(id: "b", text: "", isYou: true, createdAt: "2026-09-10T09:00:01.000Z")],
            [Message(id: "c", text: "", isYou: true, createdAt: "2026-09-10T09:00:00Z"), Message(id: "a", text: "", isYou: true, createdAt: "2026-09-10T09:00:01Z")])
        XCTAssertEqual(merged.map(\.id), ["c", "a", "b"])
    }
}

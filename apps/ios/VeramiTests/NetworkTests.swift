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
}

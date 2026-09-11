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

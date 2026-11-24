import XCTest
import UIKit
@testable import Verami

@MainActor
final class VeramiTests: XCTestCase {
    private func environmentInfo(staging: Bool) -> [String: Any] {
        ["VeramiEnvironment": staging ? "staging" : "production",
         "VeramiAPIOrigin": staging ? "https://staging-api.example.com" : "https://api.verami.app",
         "VeramiWebOrigin": staging ? "https://staging-web.example.com" : "https://intake.verami.app",
         "CFBundleIdentifier": staging ? "app.verami.ios.staging" : "app.verami.ios"]
    }
    func testEnvironmentSeparatesServiceURLsAndAppIdentity() throws {
        let staging = try AppEnvironment(info: environmentInfo(staging: true))
        let production = try AppEnvironment(info: environmentInfo(staging: false))
        XCTAssertNotEqual(staging.keychainService, production.keychainService)
        XCTAssertEqual(production.keychainService, "app.verami.ios.session")
        XCTAssertEqual(staging.webURL("dashboard/verification").absoluteString, "https://staging-web.example.com/dashboard/verification")
        XCTAssertEqual(MemberPhotoCache.url("profile-photos/test.jpg", baseURL: staging.apiOrigin)?.host, "staging-api.example.com")
        XCTAssertEqual(staging.callbackScheme, "verami-staging")
    }
    func testEnvironmentRejectsProductionMixingAndUnsafeOrigins() {
        for origin in ["https://api.verami.app", "https://intake.verami.app", "http://staging.example.com", "https://user:secret@staging.example.com", "https://staging.example.com/path", "https://staging.example.com?token=secret", "https://unconfigured.invalid", "https://staging.example.com:443", "https://staging.example.com#fragment"] {
            var info = environmentInfo(staging: true); info["VeramiAPIOrigin"] = origin
            XCTAssertThrowsError(try AppEnvironment(info: info))
        }
        var mixed = environmentInfo(staging: true); mixed["CFBundleIdentifier"] = "app.verami.ios"
        XCTAssertThrowsError(try AppEnvironment(info: mixed))
        mixed = environmentInfo(staging: false); mixed["VeramiWebOrigin"] = "https://other.example.com"
        XCTAssertThrowsError(try AppEnvironment(info: mixed))
        XCTAssertThrowsError(try AppEnvironment(info: [:]))
    }
    func testStagingCallbackCannotAuthenticateProductionApp() throws {
        let pkce = PKCE(verifier: "test", state: "state"), code = String(repeating: "a", count: 43)
        let callback = URL(string: "verami-staging://auth/callback?state=state&code=\(code)")!
        XCTAssertThrowsError(try pkce.code(from: callback))
        XCTAssertEqual(try pkce.code(from: callback, callbackScheme: "verami-staging"), code)
        XCTAssertThrowsError(try pkce.code(from: URL(string: "verami://auth/callback?state=state&code=\(code)")!, callbackScheme: "verami-staging"))
    }
    func testEnvironmentKeychainsRemainIndependent() throws {
        let prefix = "verami.tests.\(UUID().uuidString)."
        let production = KeychainStore(service: prefix + (try AppEnvironment(info: environmentInfo(staging: false))).keychainService)
        let staging = KeychainStore(service: prefix + (try AppEnvironment(info: environmentInfo(staging: true))).keychainService)
        defer { try? production.clear(); try? staging.clear() }
        try production.save(.init(accessToken: "production", refreshToken: "production-refresh", expiresAt: Date()))
        XCTAssertNil(try staging.read())
        try staging.save(.init(accessToken: "staging", refreshToken: "staging-refresh", expiresAt: Date()))
        try staging.clear()
        XCTAssertEqual(try production.read()?.accessToken, "production")
    }
    func testFictionalPortraitsAreBundledAndNeverRemotePhotoURLs() {
        for connection in PreviewContent.connections {
            let path = connection.photos?.first
            let name = PreviewContent.portraitAsset(for: path)
            XCTAssertNotNil(name)
            XCTAssertNotNil(name.flatMap { UIImage(named: $0) })
            XCTAssertNil(MemberPhotoCache.url(path))
        }
        XCTAssertNil(PreviewContent.portraitAsset(for: "preview://someone-else"))
        XCTAssertNil(PreviewContent.portraitAsset(for: "https://example.com/portrait.jpg"))
    }
    func testPKCEPublishedVector() throws {
        let pkce = PKCE(verifier: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk", state: "state")
        XCTAssertEqual(pkce.challenge, "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM")
    }
    func testRandomPKCEHasIndependentHighEntropyValues() throws {
        let a = try PKCE(), b = try PKCE()
        XCTAssertEqual(a.verifier.count, 43); XCTAssertEqual(a.state.count, 43)
        XCTAssertNotEqual(a.verifier, a.state); XCTAssertNotEqual(a.verifier, b.verifier)
    }
    func testCallbackRejectsWrongStateDuplicateCodesAndOtherDestinations() throws {
        let pkce = PKCE(verifier: "test", state: "state"), code = String(repeating: "a", count: 43)
        XCTAssertEqual(try pkce.code(from: URL(string: "verami://auth/callback?state=state&code=\(code)")!), code)
        for path in ["verami://auth/callback?state=wrong&code=\(code)", "verami://auth/callback?state=state&code=\(code)&code=\(code)", "verami://auth/callback?state=state&state=state&code=\(code)", "https://auth/callback?state=state&code=\(code)", "verami://evil/callback?state=state&code=\(code)"] {
            XCTAssertThrowsError(try pkce.code(from: URL(string: path)!))
        }
    }
    func testRequestsRequireSecureSameOriginURLs() throws {
        let base = URL(string: "https://api.verami.app")!
        for path in ["//evil.example/path", "https://evil.example/path", "messages"] { XCTAssertThrowsError(try APIClient.makeRequest(baseURL: base, path: path)) }
        XCTAssertThrowsError(try APIClient.makeRequest(baseURL: URL(string: "http://api.verami.app")!, path: "/v1/me"))
        let request = try APIClient.makeRequest(baseURL: base, path: "/v1/me", method: "POST", body: Data("{}".utf8), token: "private")
        XCTAssertEqual(request.url?.host, "api.verami.app"); XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer private")
        XCTAssertEqual(request.value(forHTTPHeaderField: "Content-Type"), "application/json")
    }
    func testPublicErrorsSupportBothServerEnvelopesWithoutExposingDebugFields() {
        XCTAssertEqual(APIClient.responseError(status: 400, data: Data(#"{"error":"validation","userMessage":"Please edit your message."}"#.utf8)), .server(400, "Please edit your message."))
        XCTAssertEqual(APIClient.responseError(status: 403, data: Data(#"{"error":{"message":"Complete your profile."}}"#.utf8)), .server(403, "Complete your profile."))
        let error = APIClient.responseError(status: 500, data: Data(#"{"stack":"secret database details"}"#.utf8))
        XCTAssertFalse(error.localizedDescription.contains("secret"))
    }
    func testKeychainRoundTripReplacementAndClear() throws {
        let store = KeychainStore(service: "verami.tests.\(UUID().uuidString)")
        defer { try? store.clear() }
        XCTAssertNil(try store.read())
        let credentials = SessionCredentials(accessToken: "access", refreshToken: "refresh", expiresAt: Date(timeIntervalSince1970: 123))
        try store.save(credentials); XCTAssertEqual(try store.read()?.refreshToken, "refresh")
        try store.save(.init(accessToken: "new", refreshToken: "rotated", expiresAt: Date()))
        XCTAssertEqual(try store.read()?.accessToken, "new")
        try store.clear(); try store.clear(); XCTAssertNil(try store.read())
    }
    func testPreviewEditsRemainLocalAndLeavingPreviewClearsMemberData() async throws {
        let store = AppStore(); store.startPreview()
        var profile = try XCTUnwrap(store.profile); profile.displayName = "Taylor"
        try await store.saveProfile(profile)
        XCTAssertEqual(store.firstName, "Taylor"); XCTAssertEqual(store.connections.count, 2)
        await store.signOut()
        XCTAssertEqual(store.phase, .welcome); XCTAssertNil(store.profile); XCTAssertTrue(store.connections.isEmpty)
    }
}

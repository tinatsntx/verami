import AuthenticationServices
import CryptoKit
import Foundation
import Security
import UIKit

struct PKCE: Sendable {
    let verifier: String
    let state: String
    var challenge: String { Self.base64URL(Data(SHA256.hash(data: Data(verifier.utf8)))) }
    init() throws {
        verifier = try Self.random()
        state = try Self.random()
    }
    init(verifier: String, state: String) { self.verifier = verifier; self.state = state }
    private static func random() throws -> String {
        var bytes = [UInt8](repeating: 0, count: 32)
        guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else { throw APIError.unavailable }
        return base64URL(Data(bytes))
    }
    static func base64URL(_ data: Data) -> String { data.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "") }
    func code(from url: URL, callbackScheme: String = "verami") throws -> String {
        guard url.scheme == callbackScheme, url.host == "auth", url.path == "/callback", let components = URLComponents(url: url, resolvingAgainstBaseURL: false) else { throw APIError.unauthorized }
        let items = components.queryItems ?? []
        guard items.filter({ $0.name == "state" }).count == 1, items.first(where: { $0.name == "state" })?.value == state,
              items.filter({ $0.name == "code" }).count == 1, let code = items.first(where: { $0.name == "code" })?.value,
              code.count == 43, code.allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-" || $0 == "_") }) else { throw APIError.unauthorized }
        return code
    }
}

@MainActor
final class WebAuthentication: NSObject, ASWebAuthenticationPresentationContextProviding {
    private var session: ASWebAuthenticationSession?
    func authenticate() async throws -> (code: String, verifier: String) {
        let pkce = try PKCE()
        let environment = AppEnvironment.current
        var components = URLComponents(url: environment.webURL("native/sign-in"), resolvingAgainstBaseURL: false)!
        components.queryItems = [.init(name: "challenge", value: pkce.challenge), .init(name: "state", value: pkce.state)]
        let callback: URL = try await withCheckedThrowingContinuation { continuation in
            let auth = ASWebAuthenticationSession(url: components.url!, callbackURLScheme: environment.callbackScheme) { url, error in
                if let error { continuation.resume(throwing: error) }
                else if let url { continuation.resume(returning: url) }
                else { continuation.resume(throwing: APIError.unauthorized) }
            }
            auth.presentationContextProvider = self
            auth.prefersEphemeralWebBrowserSession = true
            session = auth
            if !auth.start() { session = nil; continuation.resume(throwing: APIError.unavailable) }
        }
        defer { session = nil }
        return (try pkce.code(from: callback, callbackScheme: environment.callbackScheme), pkce.verifier)
    }
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows).first(where: \.isKeyWindow) ?? ASPresentationAnchor()
    }
    func cancel() { session?.cancel(); session = nil }
}

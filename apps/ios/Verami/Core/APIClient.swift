import Foundation
import UIKit

enum APIError: LocalizedError, Equatable {
    case unauthorized, invalidResponse, insecureURL, unavailable, profileNotFound, server(Int, String)
    var errorDescription: String? {
        switch self {
        case .unauthorized: "Your session has ended. Please sign in again."
        case .invalidResponse: "We couldn’t read the response. Please try again."
        case .insecureURL: "A secure connection is required."
        case .unavailable: "We couldn’t connect to Verami. Please try again."
        case .profileNotFound: "We couldn’t load your profile. Please try again."
        case .server(_, let message): message
        }
    }
}

/// Keeps the app running long enough to receive a reply; returns the call that ends it.
typealias BackgroundAssertion = @Sendable (String) async -> @Sendable () async -> Void

actor APIClient {
    let baseURL: URL
    private let session: URLSession
    private let streamSession: URLSession
    private let keychain: KeychainStore
    private let backgroundAssertion: BackgroundAssertion
    private let refreshRetryDelays: [Duration]
    private var sessionGeneration = 0
    private var refreshTask: Task<SessionCredentials, Error>?
    // Rotated credentials stay usable even if the Keychain write fails (for example, the device locked mid-refresh).
    private var rotatedCredentials: SessionCredentials?
    init(baseURL: URL = AppEnvironment.current.apiOrigin, session: URLSession? = nil, streamSession: URLSession? = nil, keychain: KeychainStore = .init(),
         backgroundAssertion: BackgroundAssertion? = nil, refreshRetryDelays: [Duration] = [.milliseconds(500), .seconds(2), .seconds(5)]) {
        self.baseURL = baseURL
        self.keychain = keychain
        self.backgroundAssertion = backgroundAssertion ?? BackgroundTaskHolder.assertion
        self.refreshRetryDelays = refreshRetryDelays
        self.session = session ?? URLSession(configuration: Self.requestConfiguration(), delegate: SecureRedirectDelegate(), delegateQueue: nil)
        self.streamSession = streamSession ?? session ?? URLSession(configuration: Self.streamConfiguration(), delegate: SecureRedirectDelegate(), delegateQueue: nil)
    }
    static func requestConfiguration() -> URLSessionConfiguration {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = 30
        configuration.timeoutIntervalForResource = 60
        configuration.urlCache = nil
        configuration.httpCookieStorage = nil
        return configuration
    }
    /// The change stream stays open for up to ten minutes with a heartbeat every few seconds,
    /// so it gets a long overall limit and a short idle limit instead of the 60 second request cap.
    static func streamConfiguration() -> URLSessionConfiguration {
        let configuration = requestConfiguration()
        configuration.timeoutIntervalForRequest = 45
        configuration.timeoutIntervalForResource = 15 * 60
        return configuration
    }
    static func makeRequest(baseURL: URL, path: String, method: String = "GET", body: Data? = nil, token: String? = nil, headers: [String: String] = [:]) throws -> URLRequest {
        guard baseURL.scheme == "https", baseURL.user == nil, baseURL.password == nil,
              path.hasPrefix("/"), !path.hasPrefix("//"),
              let url = URL(string: path, relativeTo: baseURL)?.absoluteURL,
              url.host == baseURL.host, url.scheme == baseURL.scheme else { throw APIError.insecureURL }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData)
        request.httpMethod = method
        request.httpBody = body
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if body != nil { request.setValue("application/json", forHTTPHeaderField: "Content-Type") }
        if let token { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        for (key, value) in headers { request.setValue(value, forHTTPHeaderField: key) }
        return request
    }
    func request<T: Decodable & Sendable>(_ path: String, method: String = "GET", body: Data? = nil, authenticated: Bool = true, headers: [String: String] = [:]) async throws -> T {
        let data = try await data(path, method: method, body: body, authenticated: authenticated, headers: headers)
        do { return try JSONDecoder().decode(T.self, from: data) } catch { throw APIError.invalidResponse }
    }
    func data(_ path: String, method: String = "GET", body: Data? = nil, authenticated: Bool = true, headers: [String: String] = [:]) async throws -> Data {
        let generation = sessionGeneration
        let token = authenticated ? try await validToken() : nil
        if authenticated && generation != sessionGeneration { throw CancellationError() }
        let request = try Self.makeRequest(baseURL: baseURL, path: path, method: method, body: body, token: token, headers: headers)
        let (data, response) = try await session.data(for: request)
        if authenticated && generation != sessionGeneration { throw CancellationError() }
        guard let response = response as? HTTPURLResponse else { throw APIError.invalidResponse }
        if response.statusCode == 401 { throw APIError.unauthorized }
        guard (200..<300).contains(response.statusCode) else { throw Self.responseError(status: response.statusCode, data: data) }
        return data
    }
    static func responseError(status: Int, data: Data) -> APIError {
        // Only present explicit public messages. Never expose server internals or response bodies.
        let envelope = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        let details = envelope?["error"] as? [String: Any]
        if status == 404, (details?["code"] as? String)?.uppercased() == "PROFILE_NOT_FOUND" { return .profileNotFound }
        let message = envelope?["userMessage"] as? String ?? (envelope?["error"] as? [String: Any])?["message"] as? String
        return .server(status, message ?? (status == 429 ? "Please pause a moment before trying again." : status == 403 ? "This feature isn’t available for your account yet." : "Something went wrong. Please try again."))
    }
    private func validToken() async throws -> String {
        guard let credentials = try rotatedCredentials ?? keychain.read() else { throw APIError.unauthorized }
        if credentials.expiresAt > Date().addingTimeInterval(60) { return credentials.accessToken }
        if let refreshTask { return try await refreshTask.value.accessToken }
        let generation = sessionGeneration
        let task = Task<SessionCredentials, Error> {
            let next = try await self.rotate(credentials.refreshToken)
            let credentials = next.credentials
            try Task.checkCancellation()
            guard self.sessionGeneration == generation else { throw APIError.unauthorized }
            // The server has already rotated; losing these credentials would force a token reuse later.
            self.rotatedCredentials = credentials
            try? self.keychain.save(credentials)
            return credentials
        }
        refreshTask = task
        defer { if sessionGeneration == generation { refreshTask = nil } }
        return try await task.value.accessToken
    }
    /// Rotates the refresh token. The server rotates before it answers, so a reply lost in transit is retried
    /// with the same token: inside its retry window, and while the replacement is unused, the server rotates again.
    /// Only a definite answer (a 401 or another 4xx) ends the session; dropped connections and 5xx are retried.
    private func rotate(_ refreshToken: String) async throws -> TokenResponse {
        let end = await backgroundAssertion("Verami session refresh")
        do {
            let next = try await rotateWithRetries(refreshToken)
            await end()
            return next
        } catch {
            await end()
            throw error
        }
    }
    private func rotateWithRetries(_ refreshToken: String) async throws -> TokenResponse {
        // Stay inside the server's 30 second retry window, so a retry never looks like a stolen token.
        let deadline = ContinuousClock.now + .seconds(25)
        var delays = refreshRetryDelays[...]
        while true {
            do {
                return try await request("/v1/auth/native/refresh", method: "POST", body: try Self.json(["refreshToken": refreshToken]), authenticated: false)
            } catch {
                guard Self.isTransient(error), let delay = delays.popFirst(), ContinuousClock.now + delay < deadline else { throw error }
                try await Task.sleep(for: delay)
            }
        }
    }
    static func isTransient(_ error: Error) -> Bool {
        if let error = error as? URLError { return error.code != .cancelled }
        if case APIError.server(let status, _) = error { return status >= 500 }
        return false
    }
    /// `opened` runs once, when the first line arrives, so callers can tell a stream that delivered from one that never connected.
    func consumeChanges(after cursor: String?, opened: @escaping @Sendable () async -> Void = {}, receive: @escaping @Sendable (String, MobileChange) async -> Void) async throws {
        let generation = sessionGeneration
        let token = try await validToken()
        var headers = ["Accept": "text/event-stream"]
        if let cursor { headers["Last-Event-ID"] = cursor }
        var request = try Self.makeRequest(baseURL: baseURL, path: "/v1/mobile/events", token: token, headers: headers)
        request.timeoutInterval = 45
        let (bytes, response) = try await streamSession.bytes(for: request)
        guard let http = response as? HTTPURLResponse else { throw APIError.invalidResponse }
        if http.statusCode == 401 { throw APIError.unauthorized }
        guard http.statusCode == 200 else { throw APIError.unavailable }
        var eventID = ""
        var announced = false
        for try await line in bytes.lines {
            try Task.checkCancellation()
            guard sessionGeneration == generation else { throw APIError.unauthorized }
            if !announced { announced = true; await opened() }
            if line.hasPrefix("id: ") { eventID = String(line.dropFirst(4)) }
            if line.hasPrefix("data: "), let data = String(line.dropFirst(6)).data(using: .utf8), let change = try? JSONDecoder().decode(MobileChange.self, from: data) {
                await receive(eventID, change)
            }
        }
    }
    func replaceSession(_ credentials: SessionCredentials?) throws {
        sessionGeneration += 1
        refreshTask?.cancel(); refreshTask = nil
        rotatedCredentials = nil
        if let credentials { try keychain.save(credentials) } else { try keychain.clear() }
    }
    static func json(_ value: some Encodable) throws -> Data { try JSONEncoder().encode(value) }
    static func segment(_ value: String) -> String { value.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "" }
}

struct TokenResponse: Decodable, Sendable {
    let accessToken: String
    let refreshToken: String
    let expiresIn: Double
    var credentials: SessionCredentials { .init(accessToken: accessToken, refreshToken: refreshToken, expiresAt: Date().addingTimeInterval(expiresIn)) }
}

@MainActor final class BackgroundTaskHolder {
    private var identifier: UIBackgroundTaskIdentifier = .invalid
    nonisolated static let assertion: BackgroundAssertion = { name in
        let holder = await BackgroundTaskHolder.begin(name)
        return { await holder.end() }
    }
    static func begin(_ name: String) -> BackgroundTaskHolder {
        let holder = BackgroundTaskHolder()
        holder.identifier = UIApplication.shared.beginBackgroundTask(withName: name) {
            MainActor.assumeIsolated { holder.end() }
        }
        return holder
    }
    func end() {
        guard identifier != .invalid else { return }
        UIApplication.shared.endBackgroundTask(identifier)
        identifier = .invalid
    }
}

// API routes are canonical. A redirect must never forward member credentials.
final class SecureRedirectDelegate: NSObject, URLSessionTaskDelegate, Sendable {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping @Sendable (URLRequest?) -> Void) { completionHandler(nil) }
}

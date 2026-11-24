import Foundation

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

actor APIClient {
    let baseURL: URL
    private let session: URLSession
    private let streamSession: URLSession
    private let keychain: KeychainStore
    private var sessionGeneration = 0
    private var refreshTask: Task<SessionCredentials, Error>?
    // Rotated credentials stay usable even if the Keychain write fails (for example, the device locked mid-refresh).
    private var rotatedCredentials: SessionCredentials?
    init(baseURL: URL = AppEnvironment.current.apiOrigin, session: URLSession? = nil, keychain: KeychainStore = .init()) {
        self.baseURL = baseURL
        self.keychain = keychain
        if let session { self.session = session; self.streamSession = session } else {
            self.session = Self.makeSession(resourceTimeout: 60)
            // The event stream stays open for up to 10 minutes; the per-request idle timeout still applies.
            self.streamSession = Self.makeSession(resourceTimeout: 11 * 60)
        }
    }
    private static func makeSession(resourceTimeout: TimeInterval) -> URLSession {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = 30
        configuration.timeoutIntervalForResource = resourceTimeout
        configuration.urlCache = nil
        configuration.httpCookieStorage = nil
        return URLSession(configuration: configuration, delegate: SecureRedirectDelegate(), delegateQueue: nil)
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
        var token = authenticated ? try await validToken() : nil
        if authenticated && generation != sessionGeneration { throw CancellationError() }
        var refreshedAfterRejection = false
        while true {
            let request = try Self.makeRequest(baseURL: baseURL, path: path, method: method, body: body, token: token, headers: headers)
            let (data, response) = try await session.data(for: request)
            if authenticated && generation != sessionGeneration { throw CancellationError() }
            guard let response = response as? HTTPURLResponse else { throw APIError.invalidResponse }
            if response.statusCode == 401 {
                // This device's clock can disagree with the server's. Refresh once before treating the
                // session as ended; the server rejected the request before acting on it, so a retry is safe.
                guard let rejected = token, !refreshedAfterRejection else { throw APIError.unauthorized }
                refreshedAfterRejection = true
                token = try await validToken(replacing: rejected)
                if generation != sessionGeneration { throw CancellationError() }
                continue
            }
            guard (200..<300).contains(response.statusCode) else { throw Self.responseError(status: response.statusCode, data: data) }
            return data
        }
    }
    static func responseError(status: Int, data: Data) -> APIError {
        // Only present explicit public messages. Never expose server internals or response bodies.
        let envelope = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        let details = envelope?["error"] as? [String: Any]
        if status == 404, (details?["code"] as? String)?.uppercased() == "PROFILE_NOT_FOUND" { return .profileNotFound }
        let message = envelope?["userMessage"] as? String ?? (envelope?["error"] as? [String: Any])?["message"] as? String
        return .server(status, message ?? (status == 429 ? "Please pause a moment before trying again." : status == 403 ? "This feature isn’t available for your account yet." : "Something went wrong. Please try again."))
    }
    /// `rejected` is an access token the server just answered with 401: refresh it even if the local
    /// expiry says it is still valid, unless another request has already replaced it.
    private func validToken(replacing rejected: String? = nil) async throws -> String {
        guard let credentials = try rotatedCredentials ?? keychain.read() else { throw APIError.unauthorized }
        if let rejected { if credentials.accessToken != rejected { return credentials.accessToken } }
        else if credentials.expiresAt > Date().addingTimeInterval(60) { return credentials.accessToken }
        if let refreshTask { return try await refreshTask.value.accessToken }
        let generation = sessionGeneration
        let task = Task<SessionCredentials, Error> {
            let next: TokenResponse = try await self.request("/v1/auth/native/refresh", method: "POST", body: try Self.json(["refreshToken": credentials.refreshToken]), authenticated: false)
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
    func consumeChanges(after cursor: String?, receive: @escaping @Sendable (String, MobileChange) async -> Void) async throws {
        let generation = sessionGeneration
        var token = try await validToken()
        var headers = ["Accept": "text/event-stream"]
        if let cursor { headers["Last-Event-ID"] = cursor }
        var refreshedAfterRejection = false
        var opened: (URLSession.AsyncBytes, HTTPURLResponse)
        while true {
            var request = try Self.makeRequest(baseURL: baseURL, path: "/v1/mobile/events", token: token, headers: headers)
            request.timeoutInterval = 45
            let (bytes, response) = try await streamSession.bytes(for: request)
            guard generation == sessionGeneration else { throw CancellationError() }
            guard let http = response as? HTTPURLResponse else { throw APIError.invalidResponse }
            if http.statusCode == 401 {
                // Same single refresh as `data(_:)`: a skewed clock must not end the session.
                guard !refreshedAfterRejection else { throw APIError.unauthorized }
                refreshedAfterRejection = true
                token = try await validToken(replacing: token)
                guard generation == sessionGeneration else { throw CancellationError() }
                continue
            }
            opened = (bytes, http)
            break
        }
        let (bytes, http) = opened
        guard http.statusCode == 200 else { throw APIError.unavailable }
        var eventID = ""
        for try await line in bytes.lines {
            try Task.checkCancellation()
            guard sessionGeneration == generation else { throw APIError.unauthorized }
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

// API routes are canonical. A redirect must never forward member credentials.
final class SecureRedirectDelegate: NSObject, URLSessionTaskDelegate, Sendable {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping @Sendable (URLRequest?) -> Void) { completionHandler(nil) }
}

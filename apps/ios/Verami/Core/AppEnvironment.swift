import Foundation

/// Build-time configuration only. A website or deep link cannot select an API or callback scheme.
struct AppEnvironment: Sendable {
    let name: String
    let apiOrigin: URL
    let webOrigin: URL
    let bundleIdentifier: String
    var isStaging: Bool { name == "staging" }
    var callbackScheme: String { isStaging ? "verami-staging" : "verami" }
    var keychainService: String { bundleIdentifier + ".session" }
    func webURL(_ path: String) -> URL { webOrigin.appendingPathComponent(path) }

    static let current: AppEnvironment = {
        // validate-environment.py rejects malformed settings before compilation.
        guard let value = try? AppEnvironment(info: Bundle.main.infoDictionary ?? [:]) else {
            preconditionFailure("Invalid Verami build environment")
        }
        return value
    }()

    init(info: [String: Any]) throws {
        guard let name = info["VeramiEnvironment"] as? String, ["production", "staging"].contains(name),
              let api = info["VeramiAPIOrigin"] as? String, let apiOrigin = Self.origin(api),
              let web = info["VeramiWebOrigin"] as? String, let webOrigin = Self.origin(web),
              let identifier = info["CFBundleIdentifier"] as? String,
              identifier == (name == "staging" ? "app.verami.ios.staging" : "app.verami.ios") else { throw APIError.insecureURL }
        if name == "production" {
            guard apiOrigin.absoluteString == "https://api.verami.app", webOrigin.absoluteString == "https://intake.verami.app" else { throw APIError.insecureURL }
        } else {
            let productionHosts = ["api.verami.app", "intake.verami.app", "verami.app", "www.verami.app"]
            guard !productionHosts.contains(apiOrigin.host?.lowercased() ?? ""), !productionHosts.contains(webOrigin.host?.lowercased() ?? "") else { throw APIError.insecureURL }
        }
        self.name = name; self.apiOrigin = apiOrigin; self.webOrigin = webOrigin; self.bundleIdentifier = identifier
    }

    private static func origin(_ value: String) -> URL? {
        guard let url = URL(string: value), url.scheme == "https", let host = url.host, host.contains("."),
              !host.lowercased().hasSuffix(".invalid"), url.user == nil, url.password == nil, url.port == nil,
              url.path.isEmpty, url.query == nil, url.fragment == nil else { return nil }
        return url
    }
}

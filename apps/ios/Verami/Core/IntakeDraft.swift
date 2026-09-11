import Foundation

indirect enum JSONValue: Codable, Sendable, Equatable {
    case string(String), number(Double), bool(Bool), object([String: JSONValue]), array([JSONValue]), null
    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let v = try? c.decode(Bool.self) { self = .bool(v) }
        else if let v = try? c.decode(Double.self) { self = .number(v) }
        else if let v = try? c.decode(String.self) { self = .string(v) }
        else if let v = try? c.decode([String: JSONValue].self) { self = .object(v) }
        else { self = .array(try c.decode([JSONValue].self)) }
    }
    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .string(let v): try c.encode(v)
        case .number(let v): try c.encode(v)
        case .bool(let v): try c.encode(v)
        case .object(let v): try c.encode(v)
        case .array(let v): try c.encode(v)
        case .null: try c.encodeNil()
        }
    }
    var string: String? { if case .string(let v) = self { return v }; return nil }
    var object: [String: JSONValue] { if case .object(let v) = self { return v }; return [:] }
}

struct IntakeDraft: Codable, Sendable, Equatable {
    // Preserve optional answers collected on the website when editing a draft on iPhone.
    private var value: JSONValue
    init(email: String = "") {
        value = .object(Dictionary(uniqueKeysWithValues: ["account", "basics", "location", "preferences", "dealbreakers", "media", "review"].map { ($0, JSONValue.object([:])) }))
        if !email.isEmpty { set("account.email", .string(email)) }
        set("preferences.ageMin", .number(25)); set("preferences.ageMax", .number(45))
        set("location.availability.timezone", .string(TimeZone.current.identifier))
    }
    init(from decoder: Decoder) throws { value = try JSONValue(from: decoder) }
    func encode(to encoder: Encoder) throws { try value.encode(to: encoder) }
    func get(_ path: String) -> JSONValue {
        path.split(separator: ".").reduce(value) { $0.object[String($1)] ?? .null }
    }
    func string(_ path: String) -> String { get(path).string ?? "" }
    func bool(_ path: String) -> Bool { get(path) == .bool(true) }
    func strings(_ path: String) -> [String] { if case .array(let list) = get(path) { return list.compactMap(\.string) }; return [] }
    mutating func set(_ path: String, _ newValue: JSONValue) {
        func update(_ value: JSONValue, _ keys: ArraySlice<String>) -> JSONValue {
            guard let key = keys.first else { return newValue }
            var object = value.object
            object[key] = update(object[key] ?? .object([:]), keys.dropFirst())
            return .object(object)
        }
        value = update(value, path.split(separator: ".").map(String.init)[...])
    }
    func validation(for step: String, now: Date = .now) -> String? {
        switch step {
        case "account":
            if string("account.email").isEmpty { return "Your account email is missing. Please sign in again." }
            if !bool("account.otpConsent") { return "Please choose whether to consent to phone verification before continuing." }
        case "basics":
            if string("basics.displayName").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return "Add the name you’d like people to use." }
            let formatter = DateFormatter(); formatter.calendar = Calendar(identifier: .gregorian); formatter.locale = Locale(identifier: "en_US_POSIX"); formatter.timeZone = TimeZone(secondsFromGMT: 0); formatter.dateFormat = "yyyy-MM-dd"; formatter.isLenient = false
            guard let date = formatter.date(from: string("basics.birthdate")), formatter.string(from: date) == string("basics.birthdate") else { return "Enter your birthday as YYYY-MM-DD." }
            var calendar = Calendar(identifier: .gregorian); calendar.timeZone = TimeZone(secondsFromGMT: 0)!
            if (calendar.dateComponents([.year], from: date, to: now).year ?? 0) < 18 { return "You must be 18 or older to join Verami." }
            if string("basics.relationshipIntent").isEmpty { return "Choose what you’re looking for." }
        case "location":
            if string("location.city").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return "Add your city." }
            if !TimeZone.knownTimeZoneIdentifiers.contains(string("location.availability.timezone")) { return "Enter a valid time zone, such as America/Chicago." }
        case "preferences":
            if case .number(let min) = get("preferences.ageMin"), case .number(let max) = get("preferences.ageMax"), min > max { return "Your youngest preferred age must be below your oldest preferred age." }
        case "dealbreakers":
            if ["smoking", "drinking", "wantsKids"].contains(where: { string("dealbreakers.lifestyle.\($0)").isEmpty }) { return "Choose each lifestyle preference before continuing." }
        case "review":
            if !bool("review.matchmakingConsent") || !bool("review.verificationConsent") { return "Review and accept both consent choices before submitting." }
        default: break
        }
        return nil
    }
}
struct IntakeEnvelope: Decodable, Sendable {
    var draft: IntakeDraft?
    var currentStep: String?
    var status: String?
}

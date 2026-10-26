import Foundation

struct MemberPreferences: Codable, Sendable, Equatable {
    var settings: [String: JSONValue]
    var revision: String
    func string(_ key: String) -> String { settings[key]?.string ?? "" }
    func strings(_ key: String) -> [String] { if case .array(let values) = settings[key] { return values.compactMap(\.string) }; return [] }
    func changes(from original: MemberPreferences) -> [String: JSONValue] { settings.filter { original.settings[$0.key] != $0.value } }
    var validation: String? { ["ageMin", "ageMax", "willingToTravelKm", "timezone", "politicsConsent"].compactMap { validation(for: $0) }.first }
    func validation(for key: String) -> String? {
        if ["ageMin", "ageMax", "willingToTravelKm"].contains(key), let value = settings[key], value != .null {
            guard case .number(let number) = value, number.isFinite, number.rounded() == number,
                  (key == "willingToTravelKm" ? 0.0...500.0 : 18.0...99.0).contains(number) else { return key == "willingToTravelKm" ? "Enter a whole distance from 0 to 500 km." : "Enter an age from 18 to 99." }
        }
        if ["ageMin", "ageMax"].contains(key), case .number(let youngest) = settings["ageMin"], case .number(let oldest) = settings["ageMax"], youngest > oldest { return "The youngest preferred age must not exceed the oldest." }
        if key == "timezone", let timezone = settings[key], timezone != .null, TimeZone(identifier: timezone.string ?? "") == nil { return "Choose a valid time zone, such as America/Chicago." }
        if key == "politicsConsent", settings[key] == .bool(true), ["politicalLeaning", "politicalImportance", "politicalOpenness"].contains(where: { string($0).isEmpty }) { return "Complete the optional political preferences or turn their consent off." }
        return nil
    }
    mutating func withdrawPoliticalConsent() {
        settings["politicsConsent"] = .bool(false)
        for key in ["politicalLeaning", "politicalImportance", "politicalOpenness"] { settings[key] = .null }
    }
    static var preview: Self { .init(settings: ["city": .string("Austin"), "state": .string("TX"), "timezone": .string("America/Chicago"), "values": .array([.string("Kindness"), .string("Curiosity")]), "interests": .array([.string("Books"), .string("Coffee")]), "ageMin": .number(25), "ageMax": .number(45), "relationshipIntent": .string("long_term"), "politicsConsent": .bool(false)], revision: String(repeating: "0", count: 64)) }
}
@MainActor final class PreferenceDrafts {
    struct Draft: Codable, Equatable { var original: MemberPreferences; var edited: MemberPreferences }
    private let directory: URL
    init(directory: URL? = nil) { self.directory = directory ?? URL.applicationSupportDirectory.appending(path: "PreferenceDrafts", directoryHint: .isDirectory) }
    private func file(_ account: String) -> URL? { UUID(uuidString: account) == nil ? nil : directory.appending(path: "\(account).json") }
    func read(account: String) throws -> Draft? {
        guard let url = file(account), FileManager.default.fileExists(atPath: url.path) else { return nil }
        return try JSONDecoder().decode(Draft.self, from: Data(contentsOf: url))
    }
    func save(_ draft: Draft, account: String) throws {
        guard let url = file(account) else { return }
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        var folder = directory; var values = URLResourceValues(); values.isExcludedFromBackup = true; try folder.setResourceValues(values)
        try JSONEncoder().encode(draft).write(to: url, options: [.atomic, .completeFileProtection])
    }
    func remove(account: String) throws { if let url = file(account), FileManager.default.fileExists(atPath: url.path) { try FileManager.default.removeItem(at: url) } }
    func accounts() -> Set<String> {
        let names = (try? FileManager.default.contentsOfDirectory(atPath: directory.path)) ?? []
        return Set(names.compactMap { name in name.hasSuffix(".json") && UUID(uuidString: String(name.dropLast(5))) != nil ? String(name.dropLast(5)) : nil })
    }
    func clear() throws { if FileManager.default.fileExists(atPath: directory.path) { try FileManager.default.removeItem(at: directory) } }
}

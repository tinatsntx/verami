import Foundation

/// Device-only drafts. Never backed up or shared between member accounts.
@MainActor final class ConversationDrafts {
    struct Draft: Codable, Equatable {
        var text = ""
        var pendingText: String?
        var requestID: String?
        var pendingMode: String?
        var pendingConnectionID: String?
        mutating func prepare() -> (String, String)? {
            if let pendingText, let requestID { return (pendingText, requestID) }
            let value = text.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !value.isEmpty else { return nil }
            pendingText = value; requestID = UUID().uuidString
            return (value, requestID!)
        }
        mutating func sent() {
            if text.trimmingCharacters(in: .whitespacesAndNewlines) == pendingText { text = "" }
            pendingText = nil; requestID = nil; pendingMode = nil; pendingConnectionID = nil
        }
    }
    private let directory: URL
    init(directory: URL? = nil) {
        self.directory = directory ?? URL.applicationSupportDirectory.appending(path: "ConversationDrafts", directoryHint: .isDirectory)
    }
    private func file(account: String, conversation: String) -> URL? {
        guard UUID(uuidString: account) != nil, conversation == "vera" || UUID(uuidString: conversation) != nil else { return nil }
        return directory.appending(path: "\(account)-\(conversation).json")
    }
    func read(account: String, conversation: String) -> Draft {
        guard let url = file(account: account, conversation: conversation), let data = try? Data(contentsOf: url), let draft = try? JSONDecoder().decode(Draft.self, from: data) else { return Draft() }
        return draft
    }
    func save(_ draft: Draft, account: String, conversation: String) throws {
        guard let url = file(account: account, conversation: conversation) else { return }
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        var folder = directory; var values = URLResourceValues(); values.isExcludedFromBackup = true; try folder.setResourceValues(values)
        try JSONEncoder().encode(draft).write(to: url, options: [.atomic, .completeFileProtection])
    }
    /// Accounts that have a draft saved on this device.
    func accounts() -> Set<String> {
        let names = (try? FileManager.default.contentsOfDirectory(atPath: directory.path)) ?? []
        return Set(names.compactMap { name in
            let account = String(name.prefix(36))
            return UUID(uuidString: account) != nil && name.hasSuffix(".json") ? account : nil
        })
    }
    func clear() throws { if FileManager.default.fileExists(atPath: directory.path) { try FileManager.default.removeItem(at: directory) } }
}

import Foundation

struct Dashboard: Decodable, Sendable {
    struct Member: Decodable, Sendable { let id: String; let name: String; let email: String? }
    struct Counts: Decodable, Sendable { let unreadMessages: Int; let newMatches: Int }
    struct Intake: Decodable, Sendable { let status: String }
    struct Verification: Decodable, Sendable { let phoneVerified: Bool; let selfieStatus: String }
    struct Membership: Decodable, Sendable { let status: String; let tier: String }
    struct MessageGroups: Decodable, Sendable { let matches: [Connection] }
    struct Drop: Decodable, Sendable { let nextDropAt: String }
    let user: Member
    let counts: Counts
    let intake: Intake
    let profileReadinessPercent: Int
    let verification: Verification
    let membership: Membership
    let messages: MessageGroups
    let matchDrop: Drop?
    var nextBestActions: [NextBestAction]? = nil
}

struct Connection: Decodable, Identifiable, Hashable, Sendable {
    var id: String { matchId }
    let matchId: String
    let partnerId: String
    let partnerName: String
    let status: String
    let introWindowClosed: Bool
    var unread: Bool
    var lastMessage: LastMessage?
    let warmIntro: WarmIntro?
    let plan: DatePlan?
    var photos: [String]? = nil
    struct LastMessage: Decodable, Hashable, Sendable {
        let id: String
        let text: String
        let createdAt: String
        let isYou: Bool?
    }
}

struct WarmIntro: Decodable, Hashable, Sendable {
    let headline: String
    let whyThisCouldWork: [String]
    let conversationStarter: String
    let goodNextStep: String
    let safetyNote: String?
}

struct DatePlan: Decodable, Hashable, Sendable {
    let id: String
    let status: String
    let activity: String?
    let venue: String?
    let startsAt: String?
    let isPast: Bool
}

struct Profile: Codable, Sendable {
    var displayName: String
    var email: String?
    var pronouns: String?
    var city: String?
    var state: String?
    var headline: String?
    var lookingFor: String?
    var bio: String?
    var photos: [String]
    /// Server identities for `photos`, in the same order; removal must name the photo it was shown.
    var photoIds: [String]? = nil
    var snapshotSummary: Snapshot?
    var age: Int?
    struct Snapshot: Codable, Sendable {
        let relationshipIntent: String?
        let values: [String]
        let interests: [String]
        let dealbreakers: [String]
    }
    var location: String { [city, state].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: ", ") }
}

struct ProfileEnvelope: Decodable, Sendable { let profile: Profile }
struct Message: Decodable, Identifiable, Sendable {
    let id: String
    let text: String
    let isYou: Bool
    let createdAt: String
}
struct ConciergeThread: Decodable, Sendable {
    struct Thread: Decodable, Sendable {
        struct Entry: Decodable, Sendable { let id: String; let role: String; let text: String; let createdAt: String }
        let messages: [Entry]
        let nextCursor: String?
    }
    let thread: Thread
    var messages: [Message] { thread.messages.map { Message(id: $0.id, text: $0.text, isYou: $0.role == "user", createdAt: $0.createdAt) } }
}
struct ConciergeReply: Decodable, Sendable {
    struct RequestMessage: Decodable, Sendable { let id: String; let createdAt: String }
    let actionCards: [VeraActionCard]?
    let assistantText: String
    let threadMessage: ConciergeThread.Thread.Entry
    /// The server's stored copy of the member's message, so later thread loads merge instead of duplicating it.
    let requestMessage: RequestMessage?
}
struct ChatState: Decodable, Sendable {
    let canChat: Bool
    let youConfirmed: Bool
    let themConfirmed: Bool
    let windowClosed: Bool
}
struct ChatEntry: Decodable, Sendable {
    let id: String
    let body: String
    let isYou: Bool
    let createdAt: String
    var message: Message { Message(id: id, text: body, isYou: isYou, createdAt: createdAt) }
}
struct ChatEnvelope: Decodable, Sendable { let chat: ChatState; let messages: [ChatEntry]; let nextCursor: String? }
struct ChatSent: Decodable, Sendable { let message: ChatEntry }
struct OKResponse: Decodable, Sendable { let ok: Bool }
struct SessionCredentials: Codable, Sendable {
    let accessToken: String
    let refreshToken: String
    let expiresAt: Date
}

enum PreviewContent {
    static let dashboard = Dashboard(
        user: .init(id: "preview-member", name: "Alex", email: "preview@example.invalid"),
        counts: .init(unreadMessages: 1, newMatches: 2), intake: .init(status: "submitted"),
        profileReadinessPercent: 85, verification: .init(phoneVerified: true, selfieStatus: "approved"),
        membership: .init(status: "active", tier: "FREE_CORE"), messages: .init(matches: connections), matchDrop: nil
    )
    static let connections: [Connection] = [
        Connection(matchId: "preview-jamie", partnerId: "jamie", partnerName: "Jamie", status: "active", introWindowClosed: false, unread: true,
                   lastMessage: .init(id: "hello", text: "A bookstore and coffee sounds like my kind of afternoon.", createdAt: "2026-09-10T09:00:00Z", isYou: false),
                   warmIntro: .init(headline: "A little curiosity. A lot in common.", whyThisCouldWork: ["You both make room for curiosity and meaningful conversation.", "A quiet weekend and a spontaneous adventure both sound good to you."], conversationStarter: "What’s a book you wish you could read again for the first time?", goodNextStep: "Start with a conversation, then see how it feels.", safetyNote: nil), plan: nil, photos: ["preview://jamie"]),
        Connection(matchId: "preview-morgan", partnerId: "morgan", partnerName: "Morgan", status: "active", introWindowClosed: false, unread: false, lastMessage: nil,
                   warmIntro: .init(headline: "Your next good conversation.", whyThisCouldWork: ["You both value being present and showing up for the people you care about."], conversationStarter: "What does a really good Sunday look like for you?", goodNextStep: "Share a small thing that made your week.", safetyNote: nil), plan: nil, photos: ["preview://morgan"])
    ]
    static let profile = Profile(displayName: "Alex", email: "preview@example.invalid", pronouns: "", city: "Austin", state: "TX", headline: "Making room for something real.", lookingFor: "A lasting relationship", bio: "Happiest with a good book, a long walk, and people who ask good questions.", photos: [], snapshotSummary: .init(relationshipIntent: "A lasting relationship", values: ["Curiosity", "Kindness", "Growth"], interests: ["Bookshops", "Weekend walks", "Cooking"], dealbreakers: []))
    static func portraitAsset(for path: String?) -> String? {
        switch path { case "preview://jamie": "PreviewJamie"; case "preview://morgan": "PreviewMorgan"; default: nil }
    }
    static func profile(for connection: Connection) -> Profile {
        let jamie = connection.id == "preview-jamie"
        return Profile(displayName: connection.partnerName, city: "Austin", state: "TX",
            headline: jamie ? "One more chapter. One more cup." : "A good Sunday starts outside.",
            lookingFor: "A lasting relationship",
            bio: jamie ? "I’m the person who goes into a bookshop for ten minutes and comes out an hour later. Most weekends involve a trail, something homemade, and catching up with my favorite people." : "Usually planning a morning walk, trying a recipe I’m only half qualified to make, or finding live music with friends. I appreciate people who are curious and keep their word.",
            photos: connection.photos ?? [],
            snapshotSummary: .init(relationshipIntent: "A lasting relationship", values: ["Curiosity", "Kindness", "Being present"], interests: jamie ? ["Bookshops", "Coffee", "Weekend trails"] : ["Cooking", "Live music", "Morning walks"], dealbreakers: []), age: jamie ? 29 : 32)
    }
}

extension String {
    var nonEmpty: String? { trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : self }
    /// Server timestamps carry milliseconds, so that form is tried first. Format styles are values,
    /// so parsing allocates no formatter.
    var isoDate: Date? { (try? Date(self, strategy: isoWithFractionalSeconds)) ?? (try? Date(self, strategy: isoWithoutFractionalSeconds)) }
}
private let isoWithFractionalSeconds = Date.ISO8601FormatStyle(includingFractionalSeconds: true)
private let isoWithoutFractionalSeconds = Date.ISO8601FormatStyle()

struct NextBestAction: Decodable, Identifiable, Sendable {
    var id: String { key }
    let key: String
    let category: String
    let title: String
    let detail: String
    let ctaLabel: String
    let ctaPath: String
    let conciergeMode: String
    let conciergePrompt: String
    let priority: Int
}

struct ConnectionsPage: Decodable, Sendable { let connections: [Connection]; let nextCursor: String? }
struct MobileConfiguration: Decodable, Sendable {
    struct Member: Decodable, Sendable { let id: String; let email: String; let intakeComplete: Bool }
    let user: Member
    let journeyEnabled: Bool
    let eventsEnabled: Bool
    let pushEnabled: Bool
    let credentialsEnabled: Bool?
    let membershipEnabled: Bool?
    let emailPreferencesEnabled: Bool?
    let preferencesEnabled: Bool?
    let rcfaEnabled: Bool
}
struct MobileChange: Decodable, Sendable { let kind: String; let matchId: String? }

extension Message {
    static func merging(_ existing: [Message], _ incoming: [Message]) -> [Message] {
        var unique = Dictionary(existing.map { ($0.id, $0) }, uniquingKeysWith: { _, last in last })
        for message in incoming { unique[message.id] = message }
        // Parse each timestamp once, not on every comparison.
        let dated = unique.values.map { ($0, $0.createdAt.isoDate ?? .distantPast) }
        return dated.sorted { $0.1 == $1.1 ? $0.0.id < $1.0.id : $0.1 < $1.1 }.map(\.0)
    }
}

struct VeraActionCard: Codable, Identifiable, Sendable {
    let id: String
    let kind: String
    var text: String
    let trackingId: String
    let requiresConfirm: Bool
}
enum VeraMode: String, CaseIterable, Identifiable {
    case coach, comms, planner, profile
    var id: String { rawValue }
    var title: String { switch self { case .coach: "A little guidance"; case .comms: "A thoughtful message"; case .planner: "A lovely date"; case .profile: "Your story" } }
}

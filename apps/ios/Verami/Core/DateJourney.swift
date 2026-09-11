import Foundation

struct DateJourney: Decodable, Sendable {
    var canPlan: Bool
    var plan: JourneyPlan?
}
struct JourneyPlan: Decodable, Identifiable, Sendable {
    let id: String
    var updatedAt: String
    var status: String
    var sharedStatus: String
    var activity: String?
    var venue: String?
    var startsAt: String?
    var isPast: Bool
    var yourResponse: String?
    var yourCheckIn: String?
    var partnerCheckIn: String?
    var currentUserFeedback: Feedback?
    var viewerOutcomeResolution: Outcome?
    var outcomeAlignment: Guidance?
    var viewerNextStep: NextStep?
    var nextStepAlignment: Guidance?
    struct Feedback: Decodable, Sendable { let followUpInterest: String?; let connection: Int?; let logistics: Int?; let feltSafe: Int?; let notes: String? }
    struct Outcome: Decodable, Sendable { let status: String; let intent: String?; let needsResponse: Bool }
    struct Guidance: Decodable, Sendable { let status: String; let title: String; let summary: String; let recommendedAction: String? }
    struct NextStep: Decodable, Sendable { let needsReview: Bool; let canRespond: Bool; let intent: String? }
    var isCancelled: Bool { sharedStatus == "cancelled" || sharedStatus == "closed" }
    var statusTitle: String {
        switch sharedStatus { case "agreed": "You’re both in"; case "cancelled": "Plan cancelled"; case "closed": "Connection closed"; case "change_requested": "Finding a better time"; case "paused": "A little more time"; default: "A possibility, taking shape" }
    }
    var statusDetail: String {
        switch sharedStatus { case "agreed": "You’ve both approved these details."; case "cancelled": "You can suggest something new when you’re ready."; case "closed": "This plan is no longer active."; case "change_requested": "Choose new details and give each other a chance to review them."; case "paused": "Take things at a pace that feels right to both of you."; default: yourResponse == "confirm_interest" ? "You’ve said yes. Waiting for your connection to review." : "Review the details, then let your connection know what feels right." }
    }
}
